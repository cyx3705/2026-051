import type {createNomosMap,MapCatalog,MapPresentation,NomosMap,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import type {NomosModeContext,ModeEntry,MapFieldStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
import type {ModePanelPage,PanelCommand,PanelPage,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {settingsDirty,modeDirty} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {mapAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {overlayOwners,viewerLayers} from '../contracts/panel-overlays.js';

export interface ExtensionContext {
 map:NomosMap;
 signal:AbortSignal;
 render:boolean;
 mode:string|null;
 currentSignal():AbortSignal|undefined;
 snapshot():ViewerSnapshot;
 notify(mask?:number):void;
 settingsChanged():void;
 components():string[];
 action(page:string,card:string,id:string):void;
 save():void;
 pauseTimeline():void;
 status(message:string):void;
 execute(command:PanelCommand):Promise<void>;
}
export interface ExtensionInstance {
 refresh?():void;
 notify?(mask?:number):void;
 execute?(command:PanelCommand):Promise<void>;
 cancelPending?():void;
 openPanel?(page:PanelPage):void;
 openInitialPanel?():void;
 directoryChanged?(panelsChanged:boolean):void;
 bindModes?(modes:ModeEntry[],switchMode:(id:string)=>Promise<void>):void;
 select?(id?:string):void;
 pauseTimeline?():void;
 use?(signal:AbortSignal):Promise<MapFieldStyle>;
 save?():void;
 whenSaved?():Promise<void>;
}
export interface ViewerExtension {
 presentation?:Partial<MapPresentation>;
 initialView?():MapViewSettings|Promise<MapViewSettings>;
 deferCoastIndex?():boolean;
 mount?(ctx:ExtensionContext):Promise<ExtensionInstance|void>|ExtensionInstance|void;
}
export type Contribution={id:string;entry:string};
export type Prepared=Contribution&{plugin:ViewerExtension};

export function providers(entries:Prepared[]){
 const result:Partial<MapPresentation>={};
 for(const {plugin} of entries){
  for(const name of Object.keys(plugin.presentation??{}))if(Object.hasOwn(result,name))throw Error('重复的地图呈现接口 '+name);
  Object.assign(result,plugin.presentation);
 }
 return result;
}

// A map owns one set of mode slots. Viewer components may all be absent.
export async function createExtensions(createMap:typeof createNomosMap,currentSignal:()=>AbortSignal|undefined,entries:Prepared[]){
 const life=new AbortController();
 const $=(id:string)=>document.getElementById(id)!;
 const params=new URLSearchParams(location.search),render=params.has('render');
 document.body.classList.toggle('render',render);
 const preset=params.get('appearance');
 const initialView=render?(preset===null?await readRenderAppearance(location.origin):mapAppearance(JSON.parse(preset))):{};
 if(!render)for(const {plugin} of entries)if(plugin.initialView)Object.assign(initialView,await plugin.initialView());
 const map=await createMap($('viewport'),{
  hostUrl:location.origin,workerBaseUrl:location.origin+'/',deterministic:render,interactive:!render,
  initialView,presentation:providers(entries),deferCoastIndex:entries.some(e=>e.plugin.deferCoastIndex?.()),
 });
 const {state,camera,gpu}=map.renderer;
 const pages=new Map<string,ModePanelPage>(),actions=new Map<string,(card:string,id:string)=>void>();
 const text:Record<string,string>={};
 let locked=false, catalog:MapCatalog;
 let historicalRegionsCatalog={available:false,minYear:0,maxYear:2000};
 const keys=Object.keys({...viewerLayers,terrainPrediction:1,mapStyle:1,polityLanguage:1,paperLightness:1,saturation:1,contrast:1,
  projection:1,globeLighting:1,globePitch:1,globeAtmosphere:1,sunLon:1,contourDetail:1,grid:1,displayQuality:1,
  bendStrength:1,fractalIntensity:1,sourceStrength:1,phaseShift:1,terrainFractal:1,regionTimeline:1,regionYear:1});
 function snapshot():ViewerSnapshot{
  return {fieldCatalog:catalog&&{fields:catalog.fields,fieldDirectory:catalog.fieldDirectory},
   settings:Object.fromEntries(keys.map(k=>[k,state[k]])) as unknown as ViewerSnapshot['settings'],camera:{...camera},calendarDate:state.historyDate,
   blend:state.blend,cameraInteracting:!!state.drag,gpu:!!gpu,waterOverlayAvailable:!!catalog?.fields.water,
   populationAvailable:!!catalog?.fields.population,buildingAvailable:!!catalog?.fields.building,ethnicityAvailable:!!catalog?.fields.ethnicity,busy:false,
   historicalRegions:historicalRegionsCatalog,timelineLocked:locked,text,pages:[...pages.values()],
   predictions:catalog?.fields.terrainPrediction??[]};
 }

 const reservedPages=new Set<string>();
 const context:Omit<ExtensionContext,'signal'>={
  map,render,mode:params.get('mode'),currentSignal,snapshot,
  components:()=>[...mounted.keys()],
  action:(page,card,id)=>actions.get(page)?.(card,id),
  notify(mask){for(const instance of instances())instance.notify?.(mask);},
  settingsChanged(){for(const instance of instances())instance.refresh?.();context.notify(settingsDirty);},
  status(message){text.status=message;context.notify();},
  async execute(command){
   const handler=instances().find(item=>item.execute);
   if(!handler?.execute)throw Error('地图命令组件未启用');
   await handler.execute(command);
  },
  pauseTimeline(){for(const instance of instances())instance.pauseTimeline?.();},
  save(){for(const instance of instances())instance.save?.();}
 };
 const {status,settingsChanged,pauseTimeline}=context;
 const cancelPending=()=>{for(const instance of instances())instance.cancelPending?.();};
 const openPanel=(page:PanelPage)=>{for(const instance of instances())instance.openPanel?.(page);};
 const mounted=new Map<string,{life:AbortController;instance:ExtensionInstance}>();
 let fieldOwner:AbortSignal|undefined;
 // Mask frame-local GPU switches without modifying persisted settings.

 const unmask=context.map.prepareFrame(frame=>{
  for(const feature of overlayOwners)if(!mounted.has(feature.id))for(const key of feature.overlays)frame[key]=false;
 });
 async function start(source:Prepared){
  const life=new AbortController();
  try{
   const instance:ExtensionInstance=await source.plugin.mount?.({...context,signal:life.signal})||{};
   if(instance.use&&fieldOwner&&!fieldOwner.aborted)await instance.use(fieldOwner);
   mounted.set(source.id,{life,instance});
  }catch(e){life.abort();throw e;}
 }
 function stop(id:string){
  const prev=mounted.get(id);
  mounted.delete(id);
  prev?.life.abort();
 }
 function instances(){return Array.from(mounted.values(),v=>v.instance);}
 async function useFields(signal:AbortSignal){
   fieldOwner=signal;
   const fields=instances().find(v=>v.use);
   if(fields?.use)return fields.use(signal);
   const {landStyle}=await import('../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js');
   return {...landStyle,legend:[]};
 }
 const whenSaved=async()=>{await Promise.all(instances().map(i=>i.whenSaved?.()));};
 function present(next:Prepared[]){
  map.setPresentation?.(providers(next));
  settingsChanged();
  map.invalidate();
 }
 function select(id?:string){for(const instance of instances())instance.select?.(id);}
 function reset(){
  pages.clear();actions.clear();locked=false;status('');
  $('modeDock').replaceChildren();$('modeOverlay').replaceChildren();
  select();context.notify(modeDirty);settingsChanged();map.invalidate();
 }
 function modeContext(id:string,signal:AbortSignal,close:()=>void,registerRenderApi:(api:unknown)=>void):NomosModeContext{
  return {
   map,signal,dockRoot:$('modeDock'),overlayRoot:$('modeOverlay'),apiBase:'/modes/'+id+'/api',
   panel:{
    registerPage(page,handler){
     if(reservedPages.has(page.id))throw Error('保留页签');
     pages.set(page.id,page);if(handler)actions.set(page.id,handler);context.notify(modeDirty);
     return ()=>{pages.delete(page.id);actions.delete(page.id);context.notify(modeDirty);};
    },
    updateCard(page,card,patch){
     const target=pages.get(page)?.cards.find(c=>c.id===card);
     if(target){Object.assign(target,patch);context.notify(modeDirty);}
    },
    open:openPanel,
   },
   hostControls:{
    useMapFields:()=>useFields(signal),
    whenPreferencesSaved:whenSaved,
    pauseTimeline,
    lockTimeline(value){locked=value;if(locked){cancelPending();pauseTimeline();}settingsChanged();},
    setStatus:status,registerRenderApi,close,
   }
  };
 }

 function close(){
  life.abort();cancelPending();unmask();
  for(const id of mounted.keys())stop(id);
 }
 try{
  for(const entry of entries)await start(entry);
  present(entries);
 }catch(error){close();map.dispose();throw error;}
 if(!render){
  const off=map.on('error',status);
  life.signal.addEventListener('abort',off,{once:true});
  void map.map.getCatalog().then(c=>{
   if(life.signal.aborted)return;
   catalog=c;historicalRegionsCatalog=c.historicalRegions??historicalRegionsCatalog;
   settingsChanged();
  }).catch(e=>status(e.message));
 }
 return {map,status,context:modeContext,reset,select,close,cancelPending,viewers:{start,stop,present},
  bindModes(modes:ModeEntry[],panels:Contribution[],switchMode:(id:string)=>Promise<void>){
   reservedPages.clear();reservedPages.add('home');
   for(const {id} of panels)reservedPages.add(id);
   for(const instance of instances())instance.bindModes?.(modes,switchMode);
  },
  directoryChanged(panelsChanged:boolean){
   for(const instance of instances())instance.directoryChanged?.(panelsChanged);
  },
  openInitialPanel(){for(const instance of instances())instance.openInitialPanel?.();}
 };
}
