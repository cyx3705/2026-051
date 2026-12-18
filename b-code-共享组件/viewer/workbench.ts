import type {ExtensionContext} from './extensions.js';
import type {ModeEntry} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
import type {MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {isMapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';

const recoveryKey='nomos.graphics.recovery';
let recovering=false,restoredBearing:number|undefined;
export function deferCoastIndex(){return recovering;}
export function initialView(){
 const params=new URLSearchParams(location.search);
 const initialView:MapViewSettings={};
 if(!params.has('mode')){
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
 if(!recovering&&isMapStyle(preview)){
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

 return initialView;
}

export function mount({signal,map,render,status,snapshot,notify,currentSignal}:ExtensionContext){
 if(render)return;
 const params=new URLSearchParams(location.search);
 const $=(id:string)=>document.getElementById(id)!;
 const {gpu,globe}=map.renderer;
 const startup=$('mapStartup') as HTMLDialogElement;
 if(restoredBearing!==undefined){globe.bearing=restoredBearing;restoredBearing=undefined;}
 // A lost context also invalidates the line canvas. Keep the recovery
 // action accessible even if no more frames arrive from the renderer.
 let graphicsLost=false;
 const onGraphicsLost=(event:Event)=>{
  if(graphicsLost||!(event.target instanceof HTMLCanvasElement)||!['gpuMap','lineMap'].includes(event.target.id))return;
  graphicsLost=true;startup.dataset.lost='1';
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
   const timer=setTimeout(()=>location.reload(),1000);
   signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  }catch{/* Leave the manual action visible. */}
 };
 document.addEventListener('webglcontextlost',onGraphicsLost,{capture:true,signal});

 const text=snapshot().text;
 const off=map.on('status',value=>{text.borderStatus=value;notify();});
 const onFrame=map.on('frame',()=>{
  if(!startup.open||graphicsLost)return;
  if(!gpu)status('浏览器未提供 WebGL 2，地形不可用。请重启浏览器或换用支持硬件加速的浏览器。');
  else if(recovering&&gpu.draws>0)status('已恢复当前视野，暂用基础海岸线。刷新可恢复完整海岸细节。');
 });
 const buttons=new Map<string,HTMLButtonElement>();
 function bindModes(modes:ModeEntry[],switchMode:(id:string)=>Promise<void>){
  for(const button of buttons.values())button.remove();
  buttons.clear();
  for(const [i,m] of modes.entries()){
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
 const output=$('status');
 signal.addEventListener('abort',()=>{
  off();onFrame();output.textContent='';
  for(const button of buttons.values())button.remove();
 },{once:true});
 const update=()=>{if(output.textContent!==(text.status??''))output.textContent=text.status??'';};
 update();
 return {notify:update,bindModes,select(id?:string){
  for(const [key,button] of buttons)button.setAttribute('aria-pressed',String(key===id));
 }};
}
