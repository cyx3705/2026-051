import {beginEventFrame} from '../../../b-code-共享组件/map/index.js';
import {mapStyle,usesBaseAtlas} from '../../video/viewer/map-style.js';
import {connectLiveMap} from './live.js';
import {battleMcpCommands} from '../../video/contracts/command-bindings.js';
import {CombatLayer} from '../../video/viewer/combat-layer.js';
import type { Bounds, Camera, MapState } from '../../video/contracts/battle-types.js';
import { element, params } from '../../../../2026-052-NomosCore/b-code-图引擎/src/dom.js';
import {viewPresets,type ViewerAction as MapAction} from '../../../b-code-共享组件/contracts/view-presets.js';
import { MAP_OVERLAY_KEYS, TERRAIN_DETAIL_KEYS, VIEWER_ACTIONS, viewerHistoricalSettings } from '../contracts/panel.js';
import {currentTrafficRevision} from '../../video/viewer/front-field.js';
import type { PanelCommand, ViewerSettings, ViewerSnapshot } from '../contracts/panel.js';
import {settlementFrame} from '../../video/viewer/settlement-map.js';
import {viewerSettingsToBattleDynamics} from '../../video/contracts/viewer-settings.js';
import {buildCoalitionPalette} from '../../video/viewer/settlement-map.js';
import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX, normalizeDisplayQuality} from '../../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {hasHistoricalProvinces,HISTORICAL_ADMIN_FIRST_YEAR} from '../../../../2026-052-NomosCore/b-code-图引擎/src/historical-administration.js';
import {INTRO_DURATION, sceneDomainBounds, followCamera} from '../../video/viewer/record-intro.js';
import { NomosMapFractalView } from '../../../../2026-052-NomosCore/b-code-图引擎/src/fractal.js';
import { setMapViewport } from '../../../../2026-052-NomosCore/b-code-图引擎/src/map-compositor.js';
import { GlobeCamera, GlobeEyeAdaptation, SolarGaze, MERCATOR_WORLD_WIDTH, EARTH_R, DEG, RAD, clamp, wrapLon, mercatorToLonLat, lonLatToMercator, type GlobeFrame } from '../../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import type {VideoHost} from '../contracts/video-mode.js';
type BattleCode = typeof import('../../video/viewer/entry.js');

import type {NomosModeContext} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
import {createHostMap} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/host-map.js';
export async function mount(context:NomosModeContext){
const {map,apiBase,panel,signal,hostControls}=context;
const {gpu,camera,globe,cities,getRecordLines}=map.renderer;
if(!gpu)throw Error('对战模式需要 WebGL2');
const state=map.renderer.state as MapState;
const original=map.getView();
const savedGlobe={lon:globe.lon,lat:globe.lat,scale:globe.scale,pitch:globe.pitch,bearing:globe.bearing};
const started=performance.now();
const timings:Record<string,number>={};
function mark(name:string){timings[name]=Math.round(performance.now()-started);}
const $=element, canvas=$('map'),viewport=$('viewport');
const searchParams=new URLSearchParams(location.search);
const renderMode=searchParams.has('render'),batchRender=searchParams.has('batch');
// Start the host's shared request while reading preferences. It can finish
// (or fail) before the controls have mounted, so observe rejection immediately.
const initialDate=state.historyDate;
const initialYear=state.regionYear;
const initialTimeline=state.regionTimeline;
let initialCountries=renderMode?undefined:map.renderer.countries();
void initialCountries?.catch(()=>{});
const apiFetch=(path:string,init?:RequestInit)=>fetch(apiBase+path,{signal,...init});
let settingsError='';
const savedViewerSettings=renderMode?{}:await apiFetch('/viewer-settings',{signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])})
 .then(r=>{if(!r.ok)throw Error(String(r.status));return r.json();})
 .catch(error=>{signal.throwIfAborted();settingsError='读取对战设置失败，暂用默认值。'+error.message;return {};});
mark('settings');
const text:Record<string,string>={};
const draw=map.invalidate;
const isGlobeActive=()=>state.projection==='globe';
const syncCameraToGlobe=()=>globe.syncFromMercator(camera);
const world=(x:number,y:number)=>{const p=map.unproject([x,y]);return {hit:!!p,x:p?.[0]??0,y:p?.[1]??0};};
const historicalMapYear=()=>state.regionTimeline?state.regionYear:null;
const mapCityYear=()=>historicalMapYear()??2000;
const loadMapCities=()=>cities.setHistoricalYear(mapCityYear());
const historicalRegionsCatalog={available:true,minYear:0,maxYear:2000};
const hasWebglLines=true, mapCameraInteracting=()=>!!state.drag;
const gpuFailure='',resizeBuffers=map.renderer.resize;
const updateDataset=draw,updateLabels=draw;
const lineStatus=hostControls.setStatus;
let disposed=false,renderTimer:ReturnType<typeof setTimeout>;
function changed(){draw();}
const selectLayer=(name:string)=>{state.layer=name;};
const applyCameraPose=(x:number,y:number,scale:number)=>map.setView({camera:{x,y,scale}});
const clearHighlightState=()=>map.setView({highlightCountry:null});
const loadBattleModule=()=>import('../../video/viewer/entry.js');
const recordingBattle=await loadBattleModule();
let liveEventCamera:InstanceType<BattleCode['LiveEventCamera']>|undefined;
const css=document.createElement('link');css.rel='stylesheet';css.href='/modes/battle/mode.css';
context.overlayRoot.append(css);
context.dockRoot.innerHTML='<button hidden id="battleMode"></button><section class="surface live-monitor"><header><strong>现场监控区</strong><output id="clock" hidden></output></header><div id="badge"></div><p id="combatMessage" hidden></p><div id="error" role="alert"></div><button id="battleRetry" type="button" hidden>重新加载国家数据</button></section>';
Object.assign(state,{dataset:'europe',region:'europe',combatVisible:false,combatActive:false,arrows:savedViewerSettings.arrows??false,
 frontGlowStyle:savedViewerSettings.frontGlowStyle??'3',situationBoxStyle:savedViewerSettings.situationBoxStyle??'1'});
// Direct launches restore the mode's saved terrain option. A running
// workbench already owns the map configuration during a hot switch.
if(searchParams.get('mode')==='battle'&&typeof savedViewerSettings.terrainFractal==='boolean')state.terrainFractal=savedViewerSettings.terrainFractal;
const retry=$('battleRetry') as HTMLButtonElement;
if(settingsError)$('error').textContent=settingsError;
async function saveViewerPreferences(patch:Partial<ViewerSettings>){
 if(renderMode)return;
 Object.assign(savedViewerSettings,patch);
 const response=await apiFetch('/viewer-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});
 if(!response.ok)throw Error('无法保存模式设置');
}
const FRONT_DYNAMICS_KEYS=['frontFieldStrength','frontTemperature','frontTemperatureMin','frontSurgeKm'] as const;
let fractalReady:Promise<void>|undefined;
function sharedMapReady(){
 return fractalReady??=apiFetch('/frontline-fractal').then(async response=>{
  if(!response.ok)throw Error('共享分形参数载入失败');
  const meta=await response.json();
  const guidance=await NomosMapFractalView.loadGuidance().catch(error=>{
   text.borderStatus=error.message+'；继续使用共享基础分形';return null;
  });
  signal.throwIfAborted();
  state.fractalModel={bounds:meta.bounds,width:meta.gridResolution[0],height:meta.gridResolution[1],dynamics:{seed:meta.seed},guidance};
  frontline.sharedFractalModel=state.fractalModel;
  changed();
 }).catch(error=>{fractalReady=undefined;throw error;});
}
let frontLandscapeReady:Promise<void>|undefined;
async function ensureFrontLandscape(){
 if(!gpu)return;
 return frontLandscapeReady??=apiFetch('/frontline-landscape').then(async r=>{
  if(!r.ok)throw Error('战线场景观数据读取失败');
  const bytes=new Uint8Array(await r.arrayBuffer());
  signal.throwIfAborted();
  gpu.setResistanceAtlas(bytes);
 }).catch(e=>{frontLandscapeReady=undefined;throw e;});
}
let battleCode: BattleCode;
let frontline: InstanceType<BattleCode['NomosFrontline']>;
// Keep the recording contexts in their original order (terrain, frontline, lines).

let arrows: InstanceType<BattleCode['CombatArrows']>;
let arbitration: InstanceType<BattleCode['Arbitration']>;
let playback: ReturnType<BattleCode['createBattlePlayback']>;
let recordBridge: ReturnType<BattleCode['createRecordBridge']>;
function combatRegionCodes(participants:string[]){
 const codeMap=battleCode.buildCodeMap(combatLayer.data,participants);
 return participants.map(id=>codeMap[id]);
}
function regionControl(){
 return state.combatVisible&&state.combatActive&&frontline.colors?.field&&frontline.colors.revision===frontline.colorRevision
  ? {field:frontline.colors.field,occupation:frontline.colors.occupation,model:frontline.modelData} : undefined;
}
function regionPalette(){
 const factions=state.combatActive&&frontline?.scene?frontline.activeFactions():undefined;
 const historicalOwners=state.combatVisible&&hasHistoricalProvinces(historicalMapYear())?frontline?.scene?.political.countries:undefined;
 return buildCoalitionPalette(combatLayer.data,factions,state.combatActive?frontline.scene?.controlStyle.colors:undefined,historicalOwners);
}

const datasetsReady=gpu.loadGlobal();
let frontStarting=false;
const numericSettings:Partial<Record<keyof ViewerSettings,[number,number]>>={displayQuality:[DISPLAY_QUALITY_MIN,DISPLAY_QUALITY_MAX],bendStrength:[0,4],fractalIntensity:[0,2],sourceStrength:[0,1],phaseShift:[-.5,.5],globePitch:[0,62],sunLon:[-180,180],regionYear:[0,2000],frontSpeed:[.5,2],frontFieldStrength:[0,2.5],frontTemperature:[0,5],frontTemperatureMin:[0,5],frontSurgeKm:[0,101]};
const enumSettings={projection:['globe','flat'],globeLighting:['studio','solar'],frontLayer:['control','evidence','river','divide','city','mobility','speed'],frontGlowStyle:['1','2','3','4','5'],situationBoxStyle:['1','2','3','4']};
const booleanSettings=['borders','regionTimeline','waterOverlay','cities','heightOverlay','landscapeOverlay','economyOverlay','boundaryOverlay','frontfieldOverlay','trafficOverlay','eventsOverlay','combatVisible','arrows','contourDetail','grid','roi','globeAtmosphere',...TERRAIN_DETAIL_KEYS];
function saveSettings(...keys:(keyof ViewerSettings)[]){
 const values=snapshot().settings;
 return saveViewerPreferences(Object.fromEntries(keys.map(key=>[key,values[key]])));
}
function preferredFrontDynamics(){
 const {fieldStrength=1,temperature=1,temperatureMin=0,surgeKm=101}=viewerSettingsToBattleDynamics(savedViewerSettings);
 return {fieldStrength,temperature,temperatureMin:Math.min(temperature,temperatureMin),surgeKm};
}
function restoreFrontDynamics(){
 if(!frontline)return;
 const {fieldStrength,temperature,temperatureMin,surgeKm}=preferredFrontDynamics();
 frontline.setFieldStrength(fieldStrength);
 frontline.setTemperature(temperature,temperatureMin,surgeKm);
}
function restoreFrontLayer(generic=false){
 if(!frontline)return;
 const layer=savedViewerSettings.frontLayer;
 frontline.layer=typeof layer==='string'&&enumSettings.frontLayer.includes(layer)&&
  !(generic&&['river','divide','city'].includes(layer))?layer:'control';
}
function idleFrontSettings(){
 const {fieldStrength,temperature,temperatureMin,surgeKm}=preferredFrontDynamics();
 return {speed:Number(savedViewerSettings.frontSpeed??1),layer:String(savedViewerSettings.frontLayer??'control'),fieldStrength,temperature,temperatureMin,surgeKm,time:0};
}
let shared:ReturnType<typeof connectLiveMap>|undefined;
const combatLayer=new CombatLayer(()=>draw(),snapshot,execute,async({scene,model})=>{
 await sharedMapReady();signal.throwIfAborted();if(!state.combatVisible)throw Error('交战图层已关闭');frontline.pause();
try{
  playback?.clear();
  const factions=battleCode.scriptFactions({pair:scene.participants,factions:scene.factions,scenario:scene.scenario?.generator});
  const {fieldStrength,temperature,temperatureMin,surgeKm}=preferredFrontDynamics();
  Object.assign(model.dynamics,{fieldStrength,temperatureStrength:temperature,temperatureMin,surgeKm});
  frontline.loadSession(scene,model,battleCode.buildControlRegionEntries(combatLayer.data,factions));
  frontline.openEnded=true;playback.resetLiveDynamics();restoreFrontLayer(!!scene.generic);selectLayer('background');
  state.combatBounds=scene.bounds;state.combatPair=scene.participants;state.combatCountries=[...factions.red,...factions.blue];
  state.combatActive=true;frontline.active=true;
  await playback.syncLiveEpochPlans();signal.throwIfAborted();focusFrontline();
  await recordBridge.waitUntil(()=>frontline.workerReady&&!!frontline.colors,'交战初始化',frontline.worker);
  if(!frontline.gpu)await recordBridge.waitUntil(()=>!!frontline.renderPaths&&!frontline.renderBusy,'交战画面');
  if(!state.combatVisible)throw Error('交战图层已关闭');frontline.play();
 }catch(error){if(disposed)return;frontline.pause();state.combatActive=false;state.combatPair=null;state.combatCountries=undefined;draw();throw error;}
},{
 renderFrame:(rctx,rcam,rw,rh,introTime=INTRO_DURATION)=>{
  recordBridge.composeRecordFrame(rctx,rcam,rw,rh,introTime,frontline.time,true);
  canvas.dataset.recordCamera=JSON.stringify({...rcam,w:rw,h:rh});
 },
 getFrontBounds:()=>frontline.getFrontCameraBounds?.()||frontline.getFrontBounds(),
 getSceneBounds:()=>sceneDomainBounds(frontline.scene,frontline.scene?.bounds||null,isGlobeActive()),
 isFrameReady:()=>!frontline.colorPending,
 onIntroProgress:(inIntro:boolean)=>{if(inIntro){frontline.pause();frontline.seek(0);combatLayer.syncPlayback(false);}else{frontline.play();combatLayer.syncPlayback(true);}draw();},
 beginPeacetime:async()=>{
  await Promise.all([sharedMapReady(),combatLayer.load()]);
  signal.throwIfAborted();
  if(!state.combatVisible)throw Error('交战图层已关闭');
  frontline.pause();
  playback?.clear();
  const {fieldStrength,temperature,temperatureMin,surgeKm}=preferredFrontDynamics();
  const {scene,model}=battleCode.buildPeacetimeScene({fieldStrength,temperature,temperatureMin,surgeKm,duration:120});
  const halfW=Math.max(50000,camera.scale*state.width*0.5),halfH=Math.max(50000,camera.scale*state.height*0.5);
  scene.bounds=[camera.x-halfW,camera.y-halfH,camera.x+halfW,camera.y+halfH];
  scene.borderBounds=scene.bounds;model.bounds=scene.bounds;
  frontline.loadSession(scene,model,[]);
  frontline.openEnded=true;
  playback.resetLiveDynamics();
  playback.recordLiveCamera({time:0,mode:'focus',center:[camera.x,camera.y],scale:camera.scale});
  restoreFrontLayer(true);selectLayer('background');
  state.combatBounds=scene.bounds;state.combatPair=[];state.combatCountries=undefined;
  state.combatActive=false;frontline.active=false;
  await playback.syncLiveEpochPlans();
  signal.throwIfAborted();
  frontline.play();
  draw();
 },
 finalizeRecording:()=>{
  frontline.pause();
  const dur=Math.max(2,Math.ceil(Math.max(2,frontline.time)));
  if(frontline.scene){frontline.scene.scenario.duration=dur;frontline.openEnded=false;}
  if(playback.plan)playback.plan.script.meta.duration=dur;
  combatLayer.syncPlayback(false);
  draw();
  return dur;
 },
 exportBattleScript:()=>playback.buildLiveBattleScript(Math.max(2,Math.ceil(Math.max(2,frontline.time)))),
 arbitrationFrozen:()=>frontline?.frozen??false,
 onDemoComplete:()=>{
  if(frontline.scene?.settlement){frontline.pause();return;}
  frontline.pause();frontline.active=false;
  state.combatActive=false;state.combatPair=null;state.combatCountries=undefined;state.combatBounds=null;state.warBorderMap=undefined;
  combatLayer.active=false;combatLayer.arrowMode=false;combatLayer.redSelection=[];combatLayer.blueSelection=[];combatLayer.cacheKey='';
  // TODO: 后续在此接入"省份划分"功能；当前直接恢复按原国界绘制
  changed();combatLayer.update();
 }
});
combatLayer.frameUploads=!renderMode;
// The solver reads areas on the mode backend. A one-item query starts the
// same cached province/county work without sending polygons to the browser.
const solverMap=createHostMap(apiFetch);
const warming=new Set<string>();
function prepareSelection(){
 if(!combatLayer.data||combatLayer.historicalYear!==2000)return;
 const {redSelection:red,blueSelection:blue}=combatLayer;
 if(red.length&&blue.length)frontline.prepareGpu();
 // Limit speculative work to one member per side, even for a large alliance.
 for(const id of [red[0],blue[0]]){
  if(!id||warming.has(id))continue;
  const country=battleCode.buildCodeMap(combatLayer.data,[id])[id];
  if(!country)continue;
  warming.add(id);
  for(const kind of ['province','county'] as const){
   const half=MERCATOR_WORLD_WIDTH/2;
   void solverMap.findFeatures(kind,[-half,-half,half,half],{country,limit:1,signal})
    .catch(()=>{/* The solver still performs its own authoritative query. */});
  }
 }
}
combatLayer.onToolsChanged=()=>{
 if(renderMode||disposed||frontline?.scene)return;
 if(combatLayer.redSelection.length||combatLayer.blueSelection.length)prepareSelection();
 map.invalidate();
};
combatLayer.ensureCities=()=>{liveEventCamera?.cancel();void loadMapCities();};
combatLayer.onCityAttack=async city=>{
 if(!shared?.active)return playback.attackCities(city);
 const receipt=await shared.edit(battleMcpCommands.orders,{city:city.zhName||city.name,pickedWorld:[city.x,city.y]});
 return receipt.description;
};
function focusFrontline(overview=false){
 if(!frontline.scene)return;
 const sb=sceneDomainBounds(frontline.scene,frontline.scene.bounds,isGlobeActive())||frontline.scene.bounds;
 let cx:number,cy:number,sc:number;
 if(overview){
  const fb=frontline.getFrontBounds?.();
  const x0=fb?Math.min(sb[0],fb[0]):sb[0],y0=fb?Math.min(sb[1],fb[1]):sb[1];
  const x1=fb?Math.max(sb[2],fb[2]):sb[2],y1=fb?Math.max(sb[3],fb[3]):sb[3];
  cx=(x0+x1)/2;cy=(y0+y1)/2;sc=Math.max((x1-x0)/Math.max(1,state.width),(y1-y0)/Math.max(1,state.height))*1.08;
 }else{
  const fb=frontline.getFrontBounds?.()||frontline.getFrontCameraBounds?.()||frontline.scene.borderBounds||sb;
  const cam=followCamera(sb,fb,Math.max(1,state.width),Math.max(1,state.height));
  cx=cam.x;cy=cam.y;sc=cam.scale;
 }

 applyCameraPose(cx,cy,sc);
}
function exportView(){return {camera:{...camera},...viewSettings()};}
function viewSettings(){return {projection:state.projection,globeLighting:state.globeLighting,globeAtmosphere:state.globeAtmosphere,sunLon:state.sunLon,layers:{borders:state.borders,waterOverlay:state.waterOverlay,cities:state.cities,heightOverlay:state.heightOverlay,landscapeOverlay:state.landscapeOverlay,economyOverlay:state.economyOverlay,boundaryOverlay:!!state.boundaryOverlay,frontfieldOverlay:!!state.frontfieldOverlay,trafficOverlay:!!state.trafficOverlay,events:!!state.eventsOverlay},contourDetail:state.contourDetail,terrainFractal:state.terrainFractal,terrainSuperResolution:state.terrainSuperResolution,phaseShift:state.phaseShift,bendScale:state.bendScale,crossSamples:state.crossSamples,layer:state.layer,frontLayer:frontline?.layer??'control',glowStyle:Number(state.frontGlowStyle??3),situationStyle:Number(state.situationBoxStyle??1),range:state.bendStrength,intensity:state.fractalIntensity,sourceStrength:state.sourceStrength,displayQuality:state.displayQuality,regionTimeline:state.regionTimeline,regionYear:state.regionYear,regionFill:state.regionFill,boundaryYear:state.boundaryYear,boundaryScale:state.boundaryScale};}
const actions:Record<Exclude<import('../contracts/panel.js').ViewerAction,MapAction>,()=>void|Promise<void>>={

 frontDeclareWar:async()=>{
  if(!combatLayer.coalitionReady)throw Error('请先在地图右键选择红方与蓝方国家，再在外交系统点击开战');
  if(shared?.active)shared.leave();
  if(frontline.scene?.peacetime){
   frontline.pause();
   const red=[...combatLayer.redSelection],blue=[...combatLayer.blueSelection];
   await arbitration.setAlliance({red,blue,declaration:'red',mapMarker:true});
   playback.recordLiveCamera({mode:'auto',time:Number((frontline.time+0.05).toFixed(2))});
   if(playback.plan)playback.plan.script.transitions=(frontline.scene?.transitions??[]).map(t=>({...t}));
   if(!frontline.scene?.settlement&&frontline.time>=frontline.scene.scenario.duration)frontline.openEnded=true;
   frontline.play();
   combatLayer.syncPlayback(true);
   combatLayer.update();
   draw();
   return;
  }
  frontline.prepareGpu();
  await combatLayer.startCoalition();
  combatLayer.update();
  draw();
 },
 frontRecord:()=>combatLayer.toggleRecording(),
 frontPlay:async()=>{
  if(!frontline.scene)throw Error('请先点击「开始录制」进入战前时间轴，或在「外交系统」开战');
  if(frontline.playing)frontline.pause();
  else{
   if(!frontline.scene?.settlement&&frontline.time>=frontline.scene.scenario.duration)frontline.openEnded=true;
   frontline.play();
  }
  combatLayer.syncPlayback(frontline.playing);
  combatLayer.update();
  draw();
 },
 frontFocus:focusFrontline,
 frontOverview:()=>{
  if(frontline?.active&&frontline.scene)return focusFrontline(true);
  if(isGlobeActive())map.action('viewGlobe');
  else{
   Object.assign(camera,{x:0,y:0,scale:Math.max(MERCATOR_WORLD_WIDTH/state.width,MERCATOR_WORLD_WIDTH/state.height)*1.03});
   state.detailFocus=undefined;syncCameraToGlobe();changed();
  }
 },
 frontSave:()=>{if(!frontline.scene)throw Error('请先载入交战场景');const blob=new Blob([JSON.stringify(frontline.scene.settlement?playback.buildLiveBattleScript():frontline.scene.scenario,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nomos-combat-instructions.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},
 frontSaveScript:()=>{const bs=playback.buildLiveBattleScript();if(!bs)throw Error('请先载入交战场景');const blob=new Blob([battleCode.formatBattleScript(bs)],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nomos-battle.nomos';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},
};
let battleOpening:Promise<void>|undefined;
let battleModeRevision=0;
let stopWaiting:AbortController|undefined;
function cancelBattleOpening(){
 if(!battleOpening)return;
 ++battleModeRevision;
 stopWaiting?.abort();
 battleOpening=undefined;
 combatLayer.setModePreparing(false);
}

function openBattleMode(){
 if(battleOpening)return battleOpening;
 if(state.combatVisible&&combatLayer.data)return Promise.resolve();
 const revision=++battleModeRevision;
 const wait=stopWaiting=new AbortController();
 combatLayer.setModePreparing(true);
 combatLayer.show(true);
 retry.hidden=true;
 combatLayer.error='';
 // The host serializes mode changes behind mount(). Keep it free to unmount
 // while its own country request is in flight. Never cancel the host request.
 battleOpening=(async()=>{
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{
   const pending=initialCountries;
   initialCountries=undefined;
   const data=await Promise.race([
    pending&&initialTimeline===state.regionTimeline&&initialYear===state.regionYear&&initialDate===state.historyDate
     ?pending:map.renderer.countries(),
    new Promise<never>((_,reject)=>{
     wait.signal.addEventListener('abort',()=>reject(wait.signal.reason),{once:true});
     timeout=setTimeout(()=>reject(Error('国家数据加载超时')),20000);
    })
   ]);
   if(disposed||revision!==battleModeRevision)return;
   const year=mapCityYear();
   combatLayer.useMapCountries(data,year,year<2000?state.historyDate??undefined:undefined,map.renderer.packedCountries);
   state.combatVisible=true;
   mark('countries');
   changed();
  }catch(error){
   if(disposed||revision!==battleModeRevision)return;
   retry.hidden=false;
   combatLayer.error='无法载入国家区域。'+(error as Error).message;
  }finally{
   clearTimeout(timeout);
   if(stopWaiting===wait)stopWaiting=undefined;
   if(!disposed&&revision===battleModeRevision){
    battleOpening=undefined;
    combatLayer.setModePreparing(false);
   }
  }
 })();
 return battleOpening;
}

async function execute(command:PanelCommand){
 signal.throwIfAborted();
 if(command.kind==='import'||command.kind==='action'&&['frontDeclareWar','frontRecord'].includes(command.name)){
  await battleOpening;
  signal.throwIfAborted();
  if(!combatLayer.data)throw Error('请先重新加载国家数据');
 }
 if(command.kind==='setting'&&command.key==='projection'||command.kind==='action'&&(command.name==='frontFocus'||viewPresets.some(p=>p.kind==='flight'&&p.name===command.name)))liveEventCamera?.cancel();
 if(command?.kind==='import'||command?.kind==='seek'||command?.kind==='situation'||
    command?.kind==='action'&&command.name.startsWith('front')||
    command?.kind==='setting'&&command.key.startsWith('front')&&command.key!=='frontfieldOverlay'){
  await ensureBattle();
 }
 if(shared?.active){
  if(command.kind==='action'&&command.name==='frontPlay'){await shared.edit(shared.advancing?'pause':'play');return;}
  if(command.kind==='seek'){await shared.seek(command.time);return;}
  if(command.kind==='situation'){await shared.edit('situation',command);return;}
  if(command.kind==='setting'&&(FRONT_DYNAMICS_KEYS as readonly string[]).includes(command.key)){
   const {key,value}=command;
   const [min,max]=numericSettings[key]!;
   if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('参数超出有效范围');
   if(key==='frontSurgeKm'){
    await shared.edit('dynamics',{surgeKm:value});
    await saveViewerPreferences({frontSurgeKm:value});
   }else if(key==='frontFieldStrength'){
    await shared.edit('dynamics',{fieldStrength:value});
    await saveViewerPreferences({frontFieldStrength:value});
   }else{
    const temperature=key==='frontTemperature'?value:frontline.temperature;
    const temperatureMin=Math.min(temperature,key==='frontTemperatureMin'?value:frontline.temperatureMin??frontline.temperature);
    await shared.edit('dynamics',{temperature,temperatureMin});
    await saveViewerPreferences({frontTemperature:temperature,frontTemperatureMin:temperatureMin});
   }
   return;
  }
  if(command.kind==='import'||command.kind==='setting'&&command.key==='combatVisible')shared.leave();
 }

 if(!command||typeof command!=='object')throw Error('无效命令');
 if(frontline?.scene?.settlement&&command.kind==='situation')throw Error('已确认停战');
 if(frontline?.frozen&&(command.kind==='setting'&&['combatVisible','frontFieldStrength','frontTemperature','frontTemperatureMin','frontSurgeKm'].includes(command.key)||command.kind==='seek'||command.kind==='import'||command.kind==='situation'||command.kind==='action'&&command.name==='frontPlay'))throw Error('请先确认或取消仲裁');
 if(command.kind==='exportView'){if(frontline?.scene?.generic)throw Error('此交战请使用右下角结束录制保存视频。');return exportView();}
 if(command.kind==='action'){
  const name=command.name;
  if(!VIEWER_ACTIONS.includes(name))throw Error('未知地图操作');
  const preset=viewPresets.find(p=>p.name===name);
  if(preset)map.action(preset.name);
  else await actions[name as keyof typeof actions]();
  return;
 }
 if(command.kind==='seek'||command.kind==='import'||command.kind==='situation'){
  return playback.execute(command);
 }
 if(command.kind!=='setting')throw Error('未知命令');const {key,value}=command;
 if(key in numericSettings){const [min,max]=numericSettings[key]!;if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||(key==='regionYear'&&!Number.isInteger(value)))throw Error('参数超出有效范围');}
 else if(key in enumSettings){if(!(enumSettings[key] as string[]).includes(String(value)))throw Error('未知参数值');}

 else if(!booleanSettings.includes(key)||typeof value!=='boolean')throw Error('未知地图参数');
 if(key==='regionTimeline'||key==='regionYear')throw Error('请退出模式后切换年份');
 if(key==='eventsOverlay'){
  map.setView({layers:{events:value}});
  changed();await saveSettings(key);return;
 }
 if(key==='terrainFractal'){state.terrainFractal=!!value;draw();await saveSettings(key);return;}
 if(key==='frontfieldOverlay'&&value)await ensureFrontLandscape();
 if(key==='frontSpeed'){
  if(frontline.remote&&shared?.active)await shared.setRate(Number(value));
  frontline.speed=Number(value);await saveViewerPreferences({frontSpeed:frontline.speed});return;
 }
 if(key==='frontSurgeKm'){frontline.setTemperature(frontline.temperature,frontline.temperatureMin,value);playback.recordLiveDynamicChange({surgeKm:value});draw();await saveSettings(key);return;}
 if(key==='frontFieldStrength'){frontline.setFieldStrength(value);playback.recordLiveDynamicChange({fieldStrength:value});draw();await saveSettings(key);return;}
 if(key==='frontTemperatureMin'){
  frontline.setTemperature(frontline.temperature,value);
  playback.recordLiveDynamicChange({temperatureMin:frontline.temperatureMin});
  draw();await saveSettings('frontTemperature','frontTemperatureMin');return;
 }
 if(key==='frontTemperature'){
  frontline.setTemperature(value,frontline.temperatureMin??frontline.temperature);
  playback.recordLiveDynamicChange({temperature:value,temperatureMin:frontline.temperatureMin});draw();await saveSettings('frontTemperature','frontTemperatureMin');return;
 }
 if(key==='frontLayer'){if(frontline.scene?.generic&&['river','divide','city'].includes(value as string))throw Error('通用交战尚未接入此证据图层');frontline.layer=value;draw();await saveSettings(key);return;}
 if(key==='frontGlowStyle'){state.frontGlowStyle=String(value) as ViewerSettings['frontGlowStyle'];draw();await saveSettings(key);return;}
 if(key==='situationBoxStyle'){state.situationBoxStyle=String(value) as ViewerSettings['situationBoxStyle'];draw();await saveSettings(key);return;}
 if(key==='combatVisible'){
  if(value){
   await openBattleMode();
   if(state.combatVisible)await saveSettings(key);
   return;
  }
  cancelBattleOpening();playback?.clear();clearHighlightState();combatLayer.end();
  if(frontline){frontline.pause();frontline.active=false;}
  state.combatActive=false;state.combatPair=null;state.combatVisible=false;
  restoreFrontDynamics();restoreFrontLayer();combatLayer.show(false);changed();await saveSettings(key);return;
 }
 Object.assign(state,{[key]:value});

 changed();await saveSettings(key);
}
function snapshot():ViewerSnapshot{
 const front=frontline??idleFrontSettings();
 const settings={projection:state.projection,globeLighting:state.globeLighting,...Object.fromEntries([...booleanSettings,...Object.keys(numericSettings).filter(k=>k!=='frontSpeed'&&k!=='frontFieldStrength'&&k!=='frontTemperature'&&k!=='frontTemperatureMin'&&k!=='frontSurgeKm')].map(k=>[k,state[k]])),frontSpeed:frontline?.remote&&shared?.active?shared.rate:front.speed,frontFieldStrength:front.fieldStrength,frontTemperature:front.temperature,frontTemperatureMin:front.temperatureMin??front.temperature,frontSurgeKm:front.surgeKm??101,frontLayer:front.layer,frontGlowStyle:String(state.frontGlowStyle??'3'),situationBoxStyle:String(state.situationBoxStyle??'1')} as ViewerSettings;
 settings.regionFill=state.combatVisible;
 return {settings,camera:{...camera},text:{...text,status:$('status').textContent,error:$('error').textContent,frontError:frontline?.error||''},gpu:!!gpu,waterOverlayAvailable:hasWebglLines,historicalRegions:historicalRegionsCatalog,cameraInteracting:mapCameraInteracting(),busy:frontStarting,
  combat:{active:!!state.combatActive,loaded:!!frontline?.scene,showcase:!!frontline?.scene?.showcase&&state.combatVisible,playing:frontline?.remote&&shared?.active?shared.advancing:!!frontline?.playing,time:front.time,duration:frontline?.scene?.scenario.duration??300,title:frontline?.scene?.title,participants:state.combatPair||frontline?.scene?.participants}};
}
const cityAtPointer=(clientX:number,clientY:number)=>{
 if(cities.historicalYear!==mapCityYear())return;
 const bounds=canvas.getBoundingClientRect();
 return cities.cityAt(clientX-bounds.left,clientY-bounds.top);
};
function wireSharedBattle(){
 if(!shared||!frontline)return;
 frontline.remoteOrders=async items=>{
  const orders=items.map(item=>{
   const {from,to,point,target,...rest}=item;
   const xy=(p:{x:number;y:number}|undefined)=>p&&[p.x,p.y];
   return {...rest,kind:item.kind??'attack',from:xy(from),to:xy(to),point:xy(point),target:xy(target)};
  });
  await shared!.edit('orders',{items:orders});return [];
 };
 arbitration.remote=(action,args)=>shared!.edit(action,args).then(r=>r.value);
}

let mounting:ReturnType<typeof mountBattle>|undefined;
function ensureBattle(){return mounting??=mountBattle({map:map.map});}
async function mountBattle(host:VideoHost){
 const module=recordingBattle??await loadBattleModule();
 module.bindBattleMap(host.map);
 battleCode=module;
 if(!renderMode)liveEventCamera=new module.LiveEventCamera((id,time)=>{
  const clock=frontline?.scene?frontline.clockAt(time):undefined;
  const scene=frontline?.epochPlans?.[clock?.epochIndex??0]?.scene??frontline?.scene;
  return module.declarationOutline(combatLayer.data,id,clock?.cumulativeBorders,scene?.political.countries);
 });
 frontline??=new module.NomosFrontline(draw,renderMode);
 frontline.sharedFractalModel=state.fractalModel;
 arrows=new module.CombatArrows(frontline,draw,message=>{combatLayer.error=message;combatLayer.update();});
 combatLayer.onModeReset=()=>arrows.cancel();
 frontline.speed=Number(savedViewerSettings.frontSpeed??1);
 if(!renderMode){restoreFrontDynamics();restoreFrontLayer();}
 playback=module.createBattlePlayback({preferredSurgeKm:()=>viewerSettingsToBattleDynamics(savedViewerSettings).surgeKm,frontline,arrows,cities,combatLayer,state,sharedMapReady,draw,text,applyCameraPose,clearHighlightState,focusFrontline,restoreFrontLayer,selectLayer,updateDataset,updateLabels,viewSettings,combatRegionCodes,bridge:()=>recordBridge});
 frontline.onEpochChanged=clock=>{
  const hasSides=clock.activeFactions.red.length>0&&clock.activeFactions.blue.length>0;
  state.combatBounds=frontline.scene.bounds;
  state.combatCountries=hasSides?[...clock.activeFactions.red,...clock.activeFactions.blue]:undefined;
  state.combatPair=hasSides?[clock.activeFactions.red[0]||clock.activeFactions.blue[0]||'Austria',clock.activeFactions.blue[0]||clock.activeFactions.red[0]||'Austria']:[];
  state.combatActive=hasSides&&!frontline.scene?.showcase;
  frontline.active=state.combatActive;
  combatLayer.active=state.combatActive;
  combatLayer.selected=clock.activeFactions.red[0]||'';
  combatLayer.opponent=clock.activeFactions.blue[0]||'';
 };
 if(!renderMode)frontline.onPlaybackTick=()=>{
  if(playback.plan&&!frontline.clockAt().activeTransition)void playback.advanceLiveScriptTo(frontline.time);
  if(frontline.active||frontline.scene?.transitions?.length)frontline.updateColors();
 };
 arbitration=new battleCode.Arbitration(
  frontline,
  signal,
  ids=>battleCode.buildCodeMap(combatLayer.data,ids),
  ()=>playback.buildLiveBattleScript(),
  s=>{if(playback.plan){playback.plan.script.settlement=s;playback.plan.script.meta.duration=battleCode.settlementEnd(s);}},
  ()=>{
   return playback.syncLiveEpochPlans().then(()=>{
    if(playback.plan){
     if(!frontline.scene?.settlement)delete playback.plan.script.settlement;
     playback.plan.script.transitions=(frontline.scene?.transitions??[]).map(t=>({...t}));
    }
    draw();
   });
  },
  t=>frontline.clockAt(t).cumulativeBorders,
  id=>battleCode.resolveCountryAnchorInAssets(combatLayer.data,cities.data?.cities||[],id,frontline.clockAt(frontline.time).cumulativeBorders),
  (id,code)=>combatLayer.data?.countries?.find((country:{id:string})=>country.id===(combatLayer.data?.countryCodes?.[code]??id))?.components?.map((component:{bounds:Bounds})=>component.bounds),
  id=>{
   const data=combatLayer.data;
   if(!data)return;
   const alias=data.aliases&&Object.hasOwn(data.aliases,id)?data.aliases[id]:undefined;
   const iso=data.countryCodes&&Object.hasOwn(data.countryCodes,id)?data.countryCodes[id]:undefined;
   return combatLayer.get(alias??iso??id)?.id;
  },
  ()=>[...(cities.data?.cities||[]),...(cities.minorData||[])].map(city=>cities.namedCity(city))
 );
 combatLayer.diplomacy=new battleCode.MapDiplomacy(combatLayer,arbitration,()=>frontline.clockAt(frontline.time),()=>draw(),()=>{
  if(shared?.active){void shared.edit('play').catch(e=>{combatLayer.error=e.message;combatLayer.update();});}
  else frontline.play();
 });
 if(!renderMode)combatLayer.claimEditor=battleCode.arbitrationPanel(combatLayer.diplomacyPage,arbitration,callback=>{
  const hit=(event:PointerEvent)=>{if(event.button!==0)return;event.preventDefault();event.stopImmediatePropagation();const r=viewport.getBoundingClientRect();const p=world(event.clientX-r.left,event.clientY-r.top);if(p.hit)callback([p.x,p.y]);};
  viewport.addEventListener('pointerdown',hit,{capture:true,once:true,signal});
 },()=>combatLayer.activateTab(3),()=>{
  if(shared?.active)void shared.edit('play').catch(e=>{combatLayer.error=e.message;combatLayer.update();});
  else frontline.play();
 },draw,combatLayer.signal);
 recordBridge = battleCode.createRecordBridge({
   arbitration,
   renderMode, camera, state, globe, frontline, cities, combatLayer, arrows, getRecordLines,
   datasetsReady, sharedMapReady,
   ensureFrontLandscape,getGpu: () => gpu,
   getGpuFailure: () => gpuFailure,
   isDisposed: () => disposed,
   isGlobeActive,
   getElement: $,
   resizeBuffers,
   draw,

   disposeLoop:()=>{disposed=true;clearTimeout(renderTimer);},
   clearRenderTimer:()=>clearTimeout(renderTimer),
   regionControl,
   regionPalette,
   combatRegionCodes,
 });
 wireSharedBattle();
 return recordBridge.renderAPI;
}

const api=await ensureBattle();
signal.throwIfAborted();
// The separately bundled battle compositor has its own viewport binding.
// Use the same stacking context as the host's terrain, lines and labels.
setMapViewport(canvas.parentElement);
hostControls.registerRenderApi(api);
const cleanups:Array<()=>void>=[];
Object.assign(window,{nomos:{timings,cities,gpu,frontline,arrows,combatLayer,camera,globe,state,world,execute}});
if(!renderMode){
 hostControls.lockTimeline(true);
 panel.registerPage({id:'battleTools',label:'对战工具目录',src:'/modes/battle/tools.html',cards:[]});
 $('openBattleTools').onclick=()=>panel.open('battleTools');
 retry.onclick=()=>void openBattleMode();
 void openBattleMode();
 const lost=(event:Event)=>{
  if(disposed)return;
  mark('contextLost');
  $('error').textContent='地图图形上下文丢失，请退出对战并重新加载地图。';
  console.warn('NomosBattle WebGL context lost',event.target);
 };
 viewport.addEventListener('webglcontextlost',lost,{capture:true,signal});
 if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
  const observer=new PerformanceObserver(list=>{
   for(const entry of list.getEntries())timings.longestTask=Math.max(timings.longestTask??0,Math.round(entry.duration));
  });
  observer.observe({type:'longtask'});
  cleanups.push(()=>observer.disconnect());
 }
canvas.addEventListener('pointerdown',e=>{
 const mode=combatLayer.toolMode;
 if(!state.combatActive||e.altKey)return;
 if(mode==='single'&&e.button===2){e.stopImmediatePropagation();return;}
 if((mode==='spearhead'&&e.button===0)||(mode==='fortify'&&(e.button===0||e.button===2))){
  const r=canvas.getBoundingClientRect(),p=world(e.clientX-r.left,e.clientY-r.top);
  if(p.hit!==false){
   arrows?.start(p,mode);
   e.stopImmediatePropagation();
   canvas.setPointerCapture(e.pointerId);
  }
 }
},{capture:true,signal});
canvas.addEventListener('contextmenu',e=>{

 if(combatLayer.toolMode!=='single'||!state.combatActive||e.altKey)return;
 e.preventDefault();
 arrows?.selectColor(e.clientX,e.clientY);
},{signal});
document.addEventListener('contextmenu',e=>{
 // The menu opened on pointerup can receive the same click's contextmenu event.
 if(e.target instanceof Element&&e.target.closest('.diplomacy-menu'))e.preventDefault();
},{capture:true,signal});
canvas.addEventListener('pointermove',e=>{
 if(arrows?.stroke){
  const r=canvas.getBoundingClientRect(),p=world(e.clientX-r.left,e.clientY-r.top);
  if(p.hit!==false)arrows.move(p);
  e.stopImmediatePropagation();
  return;
 }
 if(combatLayer.pickingCity){
  const city=cityAtPointer(e.clientX,e.clientY);
  canvas.title=city?.name??'';
 }else if(canvas.title)canvas.removeAttribute('title');
},{capture:true,signal});
canvas.addEventListener('pointerup',e=>{
 if(arrows?.stroke){
  e.stopImmediatePropagation();
  void arrows.finish(camera,state);
 }
},{capture:true,signal});
canvas.addEventListener('pointercancel',()=>{if(arrows?.stroke)arrows.cancel();},{signal});
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&combatLayer.pickingCity){combatLayer.pickingCity=false;combatLayer.update();draw();}
 if(e.key==='Escape'&&combatLayer.arrowMode){combatLayer.arrowMode=false;arrows?.cancel();combatLayer.update();}
},{signal});

 cleanups.push(map.on('click',({x,y,clientX,clientY,button})=>{
  if(button===0&&state.combatActive&&combatLayer.toolMode==='single'){
      void arrows?.drawTo({ x, y }, state);
    } else if (button === 0 && state.combatActive && (combatLayer.toolMode === 'pincer' || combatLayer.toolMode === 'front')) {
      void arrows?.pickPoint(combatLayer.toolMode, { x, y }, state);
    } else if (button === 0 && combatLayer.pickingCity) {
      void combatLayer.pickCity(cityAtPointer(clientX,clientY));
    }

 }),map.on('contextmenu',({x,y,clientX,clientY})=>{
   if(combatLayer.claimEditor?.active){
      void combatLayer.claimEditor.open([x, y], clientX, clientY);
    } else if (combatLayer.diplomacy?.acceptsRightClick) {
      const id = combatLayer.countryAt({ x, y }, camera, state);
      if (id) combatLayer.diplomacy.open(id, clientX, clientY);
    }

 }));
 // The relief shader may take seconds to compile. Keep Core's detailed
 // base terrain active instead of switching back to the coarse overview.
 const reliefPrograms=new Map<string,'loading'|'ready'|'failed'>();
 function reliefReady(frame:MapState){
  if(!frame.heightOverlay||frame.layer!=='background'||frame.frontfieldOverlay)return true;
  const key=frame.projection+':'+frame.globeLighting;
  if(!reliefPrograms.has(key)){
   reliefPrograms.set(key,'loading');
   void gpu.ensureProgram({...frame,coloredBorders:true}).then(()=>{
    if(disposed)return;
    reliefPrograms.set(key,'ready');mark('relief');draw();
   },error=>{
    if(disposed)return;
    reliefPrograms.set(key,'failed');
    $('error').textContent='战场地形着色器加载失败。'+error.message;
   });
  }
  return reliefPrograms.get(key)==='ready';
 }
 let paint:((ctx:CanvasRenderingContext2D)=>void)|undefined;
 let paintEvents:typeof paint;
 cleanups.push(map.prepareFrame(frame=>{
 paintEvents=undefined;
 // Before a scene starts the host keeps rendering the same camera, terrain,
 // coast and borders. Only add the selection to its existing country pass.
 if(!frontline?.scene||!state.combatVisible||!combatLayer.datasetKey||(combatLayer.busy&&!frontline.colors)){
  paint=undefined;
  combatLayer.countryGPU?.hide();
  frontline?.hideControl();
  combatLayer.lastState=null;
  if(state.combatVisible){
   Object.assign(frame,{preselectRed:combatLayer.redSelection,preselectBlue:combatLayer.blueSelection});
  }
  return;
 }
 const battleTime=frontline?.time??0;
 const showBattleEvents=state.dataset==='europe'&&state.combatVisible&&frontline?.scene&&(state.combatActive||!!frontline.scene.settlement||!!frontline.scene.showcase||!!frontline.scene.peacetime);
 if(showBattleEvents)beginEventFrame(frame,'runtime');
 const anchorForCountry=(id:string)=>battleCode.resolveCountryAnchorInAssets(combatLayer.data,cities.data?.cities||[],id);
 const chronicleEvents=showBattleEvents?frontline.getChronicleEvents(combatLayer.data?.aliases):[];
 const hasScene=state.dataset==='europe'&&state.combatVisible&&!!frontline?.scene;
 const clock=hasScene&&(state.combatActive||!!frontline.scene?.transitions?.length)?frontline.clockAt(frontline.time):null;
 const peace=hasScene&&state.combatActive?battleCode.settlementAt(frontline,frontline.time):undefined;
 const warBorderMap=clock&&Object.keys(clock.cumulativeBorders).length?battleCode.buildWarBorderMap(clock.cumulativeBorders,combatLayer.data?.borders):undefined;
 const activeTr=!peace&&!frontline?.scene?.preview?clock?.activeTransition??null:null;
 const combatCountries=clock&&(clock.activeFactions.red.length||clock.activeFactions.blue.length)?[...clock.activeFactions.red,...clock.activeFactions.blue]:state.combatCountries;
 const chronicleOverrides=chronicleEvents.length?battleCode.computeChronicleCountryOverrides(frontline.time,chronicleEvents):{};
 const countryColors=battleCode?.computeCountryColorPalette(chronicleOverrides);
 const oneSideEmpty=Boolean(clock&&!clock.activeTransition&&(!clock.activeFactions.red.length||!clock.activeFactions.blue.length));
 const basePalette=regionPalette();
 const paletteWithColors=countryColors?{...basePalette,countryColors}:basePalette;
 const frameState=settlementFrame({...frame,cities:state.cities||combatLayer.pickingCity,warBorderMap,combatCountries,regionPalette:oneSideEmpty&&!peace&&warBorderMap?{...paletteWithColors,participants:undefined,colors:undefined,sides:undefined}:paletteWithColors,regionControl:oneSideEmpty&&!peace&&warBorderMap?undefined:regionControl(),...(oneSideEmpty&&!peace&&warBorderMap?{settled:true,settlementMap:warBorderMap,combatActive:false}:{}),...(Object.keys(chronicleOverrides).length?{countryOverrides:chronicleOverrides}:{})},peace,combatLayer.data?.borders,frontline?.scene?.preview?undefined:frontline?.time);
 const parcelOwners=!renderMode&&peace&&combatLayer.claimEditor?.active?combatLayer.claimEditor.owners:undefined;
 if(parcelOwners)frameState.regionPalette={...frameState.regionPalette,parcelOwners};

  frameState.regionBorderOverlay=!!combatLayer.countryGPU&&!!frame.borders;
  const style=mapStyle(frameState);
  // Keep Core's terrain, atlas, reference ink and labels together. Only
  // replace the atlas when the scene supplies its own geometry or styling.
  const useAtlas=usesBaseAtlas(frameState);
  if(useAtlas){
   combatLayer.countryGPU?.hide();
   combatLayer.lastState=frameState;
   frame.maskSelected=true;
   frame.maskedCountries=combatCountries?.length?combatCountries:state.combatPair??[];
  }else{
   if(style.coloredBorders&&!reliefReady(frameState))style.coloredBorders=false;
   Object.assign(frame,frameState,style,{externalTerritories:true});
  }
  const frameCamera=camera;
  paint=ctx=>{
   if(!useAtlas&&state.combatVisible&&combatLayer.data)combatLayer.draw(ctx,frameCamera,{
    ...frameState,regionReferenceFrame:map.renderer.lines.referenceFrame
   });
   if(frontline){frontline.fractalDisplay=NomosMapFractalView.enabled(state);frontline.fractalStrength=state.bendStrength;frontline.fractalIntensity=state.fractalIntensity;frontline.sourceStrength=state.sourceStrength;}
   if(frontline){
    frontline.active=state.dataset==='europe'&&state.combatVisible&&state.combatActive;
    const drawFront=frontline.active&&!frontline.scene?.peacetime&&!peace&&(!renderMode||!frontline.gpu)&&!state.frontfieldOverlay;
    if(frameState.liveComposite&&(!drawFront||frontline.layer!=='control'||!frontline.colors?.field))frontline.hideControl();
    if(drawFront){
     frameState.terrainFrame={canvas:gpu.canvas,revision:gpu.draws,width:gpu.canvas.width,height:gpu.canvas.height};
     frontline.draw(ctx,frameCamera,frameState);
    }
    else if(frontline.active||hasScene&&!!frontline.scene?.transitions?.length)frontline.updateColors();
   }
   if(peace&&!frontline?.scene?.preview)battleCode.drawSettlementSequence(ctx,frameCamera,frameState,peace,frontline.time);
   else if(activeTr)battleCode.drawTransitionSequence(ctx,frameCamera,frameState,activeTr,frontline.time,playback.transitionPolys[activeTr.id],playback.transitionDetails[activeTr.id]);
    battleCode?.syncDynamicCapitals?.(cities,frontline,combatLayer.data,frontline?.time);
   if(peace&&frontline?.scene?.preview&&!renderMode)combatLayer.claimEditor?.draw(ctx,frameCamera,frameState);
   if(!peace&&!renderMode)arrows?.draw(ctx,frameCamera,frameState,clock?.simTime,combatLayer.toolMode==='single');
    cities.drawMinorPicks(ctx,frameCamera,frameState,combatLayer.pickingCity);
  };
  if(!renderMode&&!state.exportMode&&showBattleEvents&&frame.eventFrame?.opacity){
   paintEvents=ctx=>{
     const occlusions=Array.from(document.querySelectorAll('#modeDock > section, .map-dock, #controlWindow:not([hidden])'))
      .map(panel=>panel.getBoundingClientRect())
      .filter(rect=>rect.width&&rect.height)
      .map(rect=>({x:rect.left,y:rect.top,w:rect.width,h:rect.height}));
     battleCode.drawBattleMapEvents(ctx,frameCamera,frameState,battleTime,frontline,{
      aliases:combatLayer.data?.aliases,
      anchorForCountry,
      includeFront:!peace&&(state.combatActive||!!frontline.scene.showcase||!!frontline.scene.peacetime),
      includeDiplomatic:true,
      occlusions,
      layout:()=>({
       fallbackBounds:frontline.getFrontBounds()||frontline.scene.bounds,
       frontline:battleCode.buildFrontlineSurfaceContext(frontline,!!state.combatActive),
       orders:playback?.plan?.script.orders||frontline.scene.scenario?.scriptOrders,
       commands:frontline.scene.scenario?.commands,
       sceneBounds:frontline.scene.bounds,
       worldCities:state.cities?battleCode.collectWorldCities(cities,frontline.scene):undefined,
      }),
     });
   };
  }
 }),map.registerLayer('overlay',({ctx})=>paint?.(ctx)),
 map.registerLayer('events',({ctx})=>paintEvents?.(ctx)));
}
if(!renderMode&&!new URLSearchParams(location.search).has('demo')){
 let previous:{view:ReturnType<typeof exportView>;globe:{lon:number;lat:number;scale:number;pitch:number;bearing:number}}|undefined;
 shared=connectLiveMap({
  signal,
  preferredRate:()=>frontline?.speed??Number(savedViewerSettings.frontSpeed??1),
  ready:async year=>{
   await battleOpening;
   await Promise.all([datasetsReady,sharedMapReady(),combatLayer.loadDataset(year)]);
   signal.throwIfAborted();
  },
  paint:(map,geometry,v,first)=>{
   if(first&&!gpu)throw Error('共享地球需要 WebGL2');
   if(geometry){
    if(first){


     liveEventCamera?.reset();
     const {lon,lat,scale,pitch,bearing}=globe;
     previous??={view:exportView(),globe:{lon,lat,scale,pitch,bearing}};frontline.pause();playback?.clear();arrows.cancel();
     Object.assign(state,{dataset:'europe',region:'europe',projection:'globe'});
     selectLayer('background');updateDataset();
    }
    frontline.remote=true;
    if(first){
     const year=geometry.model.historicalYear??null;
     state.regionTimeline=year!==null;
     state.regionYear=year??2000;
     void loadMapCities();
    }
    frontline.loadSession(geometry.scene,geometry.model);
    restoreFrontLayer(!!geometry.scene.generic);frontline.active=!geometry.scene.showcase;
    frontline.initialFactions=geometry.initialFactions||frontline.initialFactions;
    combatLayer.active=frontline.active;combatLayer.generic=true;combatLayer.show(true);
    Object.assign(state,{combatActive:frontline.active,combatVisible:true,combatBounds:geometry.scene.bounds});
    frontline.frontBounds=v.colors?.frontBounds??null;
    frontline.activeFrontBounds=v.colors?.activeFrontBounds??v.colors?.frontBounds??null;
    if(first)focusFrontline();
   }
   const f=frontline;
   Object.assign(f.scene,{scenario:v.scenario,transitions:v.transitions,settlement:v.settlement,preview:v.preview});
   Object.assign(f,{time:map.time,colors:v.colors,fieldStrength:v.fieldStrength,temperature:v.temperature,temperatureMin:v.temperatureMin,surgeKm:v.surgeKm,
    frozen:v.frozen,situations:v.situations,chronicles:v.chronicles,chronicleCache:null,
    colorRevision:v.colors?.revision??0,renderTime:v.colors?.time,frontBounds:v.colors?.frontBounds,activeFrontBounds:v.colors?.activeFrontBounds??v.colors?.frontBounds,solverMetrics:v.colors?.metrics});
   f.gpuControlKey='';f.uploadExportField();
   const factions=f.activeFactions();
   state.combatCountries=[...factions.red,...factions.blue];state.combatPair=[factions.red[0],factions.blue[0]];
   [combatLayer.selected,combatLayer.opponent]=state.combatPair;
   arbitration.mirror(v.arbitration);
   combatLayer.update();draw();
  },
  leave:()=>{
   frontline.dispose();frontline.remote=false;frontline.active=false;frontline.scene=null;frontline.colors=null;frontline.frozen=false;
   restoreFrontDynamics();restoreFrontLayer();
   combatLayer.end();combatLayer.show(true);
   Object.assign(state,{combatActive:false,combatVisible:true,combatBounds:null,combatCountries:undefined,combatPair:null});
   if(previous){
    globe.stopMotion();Object.assign(camera,previous.view.camera);state.projection=previous.view.projection;Object.assign(globe,previous.globe);
    state.regionYear=previous.view.regionYear;state.regionTimeline=previous.view.regionTimeline;
    const year=historicalMapYear();
    void combatLayer.loadDataset(year).catch(error=>lineStatus(error.message));
    void loadMapCities();
    previous=undefined;
   }
   changed();
  }
 });

 wireSharedBattle();
}

mark('mounted');
return {unmount(){
 cancelBattleOpening();
 disposed=true;shared?.dispose();for(const fn of cleanups)fn();
 liveEventCamera?.cancel();arrows?.cancel();frontline?.dispose();combatLayer.dispose();clearTimeout(renderTimer);
 frontline?.gpu?.canvas.remove();frontline?.gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext();
 setMapViewport(null);
 canvas.removeAttribute('title');delete canvas.dataset.countryCache;
 delete (window as any).nomos;
 for(const key of ['combatVisible','combatActive','combatPair','combatBounds','combatCountries','regionPalette','frontfieldOverlay','fractalModel','dataset','region','frontGlowStyle','situationBoxStyle','arrows'])delete state[key];
 if(!renderMode){
  map.setView(original);
  if(original.projection==='globe'){globe.stopMotion();Object.assign(globe,savedGlobe);}
  hostControls.lockTimeline(false);
 }
}};
}
