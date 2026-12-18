import {createExtensions,providers,type Prepared} from './extensions.js';
import {connectCommands} from './commands.js';
import {type createNomosMap,type MapCatalog,type MapLayerFlags} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import type {NomosModeContext,ModeEntry} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
import type {ModePanelPage,PanelCommand,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {overlayFields} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {isMapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';
import {createPanelShell} from './panel-shell.js';
import {mapAppearance,type MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';


export async function createWorkbench(createMap:typeof createNomosMap,currentSignal:()=>AbortSignal|undefined,entries:Prepared[]){
const $=(id:string)=>document.getElementById(id)!;
const params=new URLSearchParams(location.search),render=params.has('render');
document.body.classList.toggle('render',render);
const renderPreset=params.get('appearance');
const initialView:MapViewSettings=!render?await entries.find(v=>v.plugin.initialView)?.plugin.initialView?.()??{}
 :renderPreset===null?await readRenderAppearance(location.origin):mapAppearance(JSON.parse(renderPreset));
// One recovery per ordinary viewer session. Never auto-reload a mounted mode
// or a render job, and never write the recovery view to saved preferences.
const recoveryKey='nomos.graphics.recovery';
let recovering=false;
let restoredBearing=0;
if(!render&&!params.has('mode')){
 try{
  const raw=sessionStorage.getItem(recoveryKey);
  if(raw){
   sessionStorage.removeItem(recoveryKey);
   const saved=JSON.parse(raw);
   if(saved.url===location.href&&Date.now()-saved.time<30000){
    Object.assign(initialView,saved.view);
    if(Number.isFinite(saved.bearing))restoredBearing=saved.bearing;
    recovering=true;
   }
  }
 }catch{/* Manual reload remains available without session storage. */}
}
const preview=params.get('style');
if(!render&&!recovering&&isMapStyle(preview)){
 initialView.mapStyle=preview;
 const language=params.get('polityLanguage');
 if(language==='en'||language==='zh')initialView.polityLanguage=language;
 if(params.get('sun')&&Math.abs(Number(params.get('sun')))<=180){
  initialView.projection='globe';
  initialView.globeLighting='solar';
  initialView.sunLon=Number(params.get('sun'));
 }
 if(params.get('paper'))initialView.paperLightness=Number(params.get('paper'));
 for(const key of ['saturation','contrast'] as const)if(params.get(key))initialView[key]=Number(params.get(key));
}
const map=await createMap($('viewport'),{
 hostUrl:location.origin,workerBaseUrl:location.origin+'/',deterministic:render,interactive:!render,
 initialView,presentation:providers(entries),deferCoastIndex:recovering,
});
const {state,camera,globe,gpu}=map.renderer;
if(recovering)globe.bearing=restoredBearing;
const pages=new Map<string,ModePanelPage>(),actions=new Map<string,(card:string,id:string)=>void>();
const text:Record<string,string>={};
let locked=false, catalog:MapCatalog, panelShell:ReturnType<typeof createPanelShell>|undefined;
let historicalRegionsCatalog={available:false,minYear:0,maxYear:2000};
const yearTrigger=$('jumpMapYear') as HTMLButtonElement;
const layerKeys:Record<string,keyof MapLayerFlags>={
 ...overlayFields,terrainPrediction:'terrainPrediction',
};
function snapshot():ViewerSnapshot{
 return {settings:Object.fromEntries(Object.keys({...layerKeys,mapStyle:1,polityLanguage:1,paperLightness:1,saturation:1,contrast:1,projection:1,globeLighting:1,globePitch:1,globeAtmosphere:1,sunLon:1,contourDetail:1,grid:1,displayQuality:1,bendStrength:1,fractalIntensity:1,sourceStrength:1,phaseShift:1,terrainFractal:1,regionTimeline:1,regionYear:1}).map(k=>[k,state[k]])) as unknown as ViewerSnapshot['settings'],camera:{...camera},calendarDate:state.historyDate,
  blend:state.blend,cameraInteracting:!!state.drag,gpu:!!gpu,waterOverlayAvailable:!!catalog?.fields.water,
  populationAvailable:!!catalog?.fields.population,ethnicityAvailable:!!catalog?.fields.ethnicity,busy:false,
  historicalRegions:historicalRegionsCatalog,timelineLocked:locked,text,pages:[...pages.values()],
  predictions:catalog?.fields.terrainPrediction??[]};
}
function status(message:string){
 $('status').textContent=text.status=message;panelShell?.notify();
}

let timelineRequest:AbortController|undefined;
async function apply(command:PanelCommand){
 if(command.kind==='action')map.action(command.name);
 else if(command.kind==='setting'&&['mapStyle','polityLanguage','paperLightness','saturation','contrast','projection','globeLighting','sunLon'].includes(command.key)){
  map.setView({[command.key]:command.value});
  if(location.search&&params.has('style')){
   const url=new URL(location.href);
   url.searchParams.delete('style');
   url.searchParams.delete('polityLanguage');
   url.searchParams.delete('paper');
   url.searchParams.delete('saturation');
   url.searchParams.delete('contrast');
   url.searchParams.delete('sun');
   params.delete('style');
   history.replaceState(history.state,'',url);
  }
 }
 else if(command.kind==='blend'){
  map.setView({blend:command.value,layers:command.enable?{[command.enable]:true}:undefined});
 }
 else if(command.key==='regionYear'||command.key==='regionTimeline'){
  if(locked)throw Error('当前模式已锁定时间轴');
  const year=command.key==='regionYear'?Number(command.value):command.value?0:2000;
  const month=Math.round(year*12);
  const date=String(Math.floor(month/12)).padStart(4,'0')+'-'+String(month%12+1).padStart(2,'0')+'-01';
  timelineRequest?.abort();
  const request=timelineRequest=new AbortController();
  try{await map.seekHistoryDate(month>=24000?null:date,request.signal);}
  finally{if(timelineRequest===request)timelineRequest=undefined;}
 }else{
  const key=layerKeys[command.key];
  map.setView(key?{layers:{[key]:command.value}}:{[command.key]:command.value});
 }
 panelShell?.settingsChanged();extensions.save();
}
const extensions=createExtensions({map,render,mode:params.get('mode'),currentSignal,status,snapshot,execute,
 notify:()=>panelShell?.notify(),pauseTimeline:()=>panelShell?.pauseMapTimeline()});
const commands=render?undefined:connectCommands(snapshot,apply,extensions.ids);
async function execute(command:PanelCommand){
 if(!commands)throw Error('离线渲染窗口不接收交互命令');
 await commands.execute(command);
}
await extensions.sync(entries);
if(!render){
 const startup=$('mapStartup') as HTMLDialogElement;
 // A lost context also invalidates the line canvas. Keep the recovery
 // action accessible even if no more frames arrive from the renderer.
 let graphicsLost=false;
 const onGraphicsLost=(event:Event)=>{
  if(graphicsLost||!(event.target instanceof HTMLCanvasElement)||!['gpuMap','lineMap'].includes(event.target.id))return;
  graphicsLost=true;
  const message=startup.querySelector('p')!,button=startup.querySelector('button')!;
  console.warn('地图图形上下文已丢失',event.target.id,(event as WebGLContextEvent).statusMessage);
  message.textContent='地图图形服务已中断，请重新加载。';
  button.hidden=false;
  if(!startup.isConnected)document.body.append(startup);
  if(!startup.open)startup.showModal();
  if(recovering||params.has('mode')||currentSignal())return;
  try{
   sessionStorage.setItem(recoveryKey,JSON.stringify({url:location.href,time:Date.now(),view:map.getView(),bearing:globe.bearing}));
   message.textContent='图形服务中断，正在恢复当前视野…';
   button.hidden=true;
   setTimeout(()=>location.reload(),1000);
  }catch{/* Leave the manual action visible. */}
 };
 document.addEventListener('webglcontextlost',onGraphicsLost,true);
 window.addEventListener('pagehide',()=>document.removeEventListener('webglcontextlost',onGraphicsLost,true),{once:true});
 map.on('error',status);
 map.on('status',value=>{text.borderStatus=value;panelShell?.notify();});
 map.on('frame',()=>{
  yearTrigger.disabled=locked;
  panelShell?.frame(state.globePitch);
  if(startup.open&&!graphicsLost&&(!gpu||gpu.draws>0)){
   startup.close();startup.remove();
   if(!gpu)status('浏览器未提供 WebGL 2，地形不可用。请重启浏览器或换用支持硬件加速的浏览器。');
   else if(recovering)status('已恢复当前视野，暂用基础海岸线。刷新可恢复完整海岸细节。');
  }
 });
 panelShell=createPanelShell(snapshot,execute,(page,card,id)=>actions.get(page)?.(card,id),extensions);
 void map.map.getCatalog().then(c=>{
  catalog=c;historicalRegionsCatalog=c.historicalRegions??historicalRegionsCatalog;
  panelShell?.settingsChanged();
 }).catch(e=>status(e.message));
 map.invalidate();
}

const buttons=new Map<string,HTMLButtonElement>();
function reset(){
   pages.clear();actions.clear();locked=false;status('');
   $('modeDock').replaceChildren();$('modeOverlay').replaceChildren();
   for(const b of buttons.values())b.setAttribute('aria-pressed','false');
   panelShell?.toolsChanged();panelShell?.settingsChanged();map.invalidate();
}
function context(id:string,signal:AbortSignal,close:()=>void,registerRenderApi:(api:unknown)=>void):NomosModeContext{
  return {
   map,signal,dockRoot:$('modeDock'),overlayRoot:$('modeOverlay'),apiBase:'/modes/'+id+'/api',
   panel:{
    registerPage(page,handler){
     if(reservedPages.has(page.id))throw Error('保留页签');
     pages.set(page.id,page);if(handler)actions.set(page.id,handler);panelShell?.toolsChanged();
     return ()=>{pages.delete(page.id);actions.delete(page.id);panelShell?.toolsChanged();};
    },
    updateCard(page,card,patch){
     const target=pages.get(page)?.cards.find(c=>c.id===card);
     if(target){Object.assign(target,patch);panelShell?.toolsChanged();}
    },
    open:page=>panelShell?.open(page),
   },
   hostControls:{
    useMapFields:()=>extensions.useFields(signal),
    whenPreferencesSaved:extensions.whenSaved,
    pauseTimeline:()=>panelShell?.pauseMapTimeline(),
    lockTimeline(value){locked=value;if(locked){timelineRequest?.abort();panelShell?.pauseMapTimeline();}panelShell?.settingsChanged();},
    setStatus:status,registerRenderApi,close,
   }
  };
}
const basePages=['home'];
const reservedPages=new Set(basePages);
function bindModes(modes:ModeEntry[],panels:string[],switchMode:(id:string)=>Promise<void>){
 for(const button of buttons.values())button.remove();
 buttons.clear();
 reservedPages.clear();
 for(const id of [...basePages,...panels])reservedPages.add(id);
if(!render)for(const [i,m] of modes.entries()){
 const b=document.createElement('button');
 b.className='surface map-mode';b.title=m.label;b.setAttribute('aria-label',m.label);
 b.setAttribute('aria-pressed','false');b.style.setProperty('--mode-offset',i*48+'px');
 if(m.iconSvg){
  const icon=new Image(22,22);icon.alt='';icon.src='data:image/svg+xml,'+encodeURIComponent(m.iconSvg);b.append(icon);
 }else b.textContent=m.label.slice(0,2);
 b.onclick=()=>void switchMode(m.id).catch(e=>status(e.message));
 $('modeSwitcher').append(b);buttons.set(m.id,b);
}
}
function openInitialPanel(){
 if(params.has('panel'))panelShell?.open(params.get('panel')!);
 else if(isMapStyle(preview))panelShell?.open('style');
 else if(params.get('blend')==='1')panelShell?.open('blend');
}
return {map,status,context,reset,bindModes,openInitialPanel,sync:extensions.sync,close(){commands?.close();extensions.close();},reloadPanels:()=>panelShell?.reloadExtensions(),
 cancelPending:()=>timelineRequest?.abort(),
 select:(id:string)=>buttons.get(id)?.setAttribute('aria-pressed','true')};
}
