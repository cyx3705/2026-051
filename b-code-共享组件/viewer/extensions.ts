import {features} from '../contracts/features.js';
import type {MapPresentation,NomosMap,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import type {PanelCommand,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {MapFieldStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';

export interface ExtensionContext {
 map:NomosMap;
 signal:AbortSignal;
 render:boolean;
 mode:string|null;
 currentSignal():AbortSignal|undefined;
 snapshot():ViewerSnapshot;
 notify():void;
 pauseTimeline():void;
 status(message:string):void;
 execute(command:PanelCommand):Promise<void>;
}
export interface ExtensionInstance {
 refresh?():void;
 pauseTimeline?():void;
 use?(signal:AbortSignal):Promise<MapFieldStyle>;
 save?():void;
 whenSaved?():Promise<void>;
}
export interface ViewerExtension {
 presentation?:Partial<MapPresentation>;
 initialView?():Promise<MapViewSettings>;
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

export function createExtensions(context:Omit<ExtensionContext,'signal'>){
 const mounted=new Map<string,{source:Prepared;life:AbortController;instance:ExtensionInstance}>();
 let fieldOwner:AbortSignal|undefined;
 // Mask frame-local GPU switches without modifying persisted settings.
 const overlays=features.filter(f=>f.overlays);
 const unmask=context.map.prepareFrame(frame=>{
  for(const feature of overlays)if(!mounted.has(feature.id))for(const key of feature.overlays!)frame[key]=false;
 });
 async function start(source:Prepared){
  const life=new AbortController();
  try{
   const instance:ExtensionInstance=await source.plugin.mount?.({...context,signal:life.signal})||{};
   if(instance.use&&fieldOwner&&!fieldOwner.aborted)await instance.use(fieldOwner);
   mounted.set(source.id,{source,life,instance});
  }catch(e){life.abort();throw e;}
 }
 function stop(id:string){
  const prev=mounted.get(id);
  mounted.delete(id);
  prev?.life.abort();
 }
 function instances(){return Array.from(mounted.values(),v=>v.instance);}
 return {
  async sync(next:Prepared[]){
   const patch=providers(next);
   for(const {source} of [...mounted.values()])if(!next.some(v=>v.id===source.id))stop(source.id);
   for(const source of next){
    const previous=mounted.get(source.id)?.source;
    if(previous?.entry===source.entry)continue;
    stop(source.id);
    try{await start(source);}
    catch(error){if(previous)await start(previous);throw error;}
   }
   context.map.setPresentation?.(patch);
   context.map.invalidate();
  },
  ids:()=>[...mounted.keys()],
  refresh(){for(const instance of instances())instance.refresh?.();},
  pauseTimeline(){for(const instance of instances())instance.pauseTimeline?.();},
  save(){for(const instance of instances())instance.save?.();},
  async whenSaved(){await Promise.all(instances().map(i=>i.whenSaved?.()));},
  async useFields(signal:AbortSignal){
   fieldOwner=signal;
   const fields=instances().find(v=>v.use);
   if(fields?.use)return fields.use(signal);
   const {landStyle}=await import('../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js');
   return {...landStyle,legend:[]};
  },
  close(){unmask();for(const id of mounted.keys())stop(id);}
 };
}
