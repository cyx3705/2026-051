import {callTool} from '../contracts/tool-client.js';
import {settingsTool} from '../contracts/viewer-tools.js';
import type {ExtensionContext} from './extensions.js';
import type {MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {mapAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-appearance.js';
const storageKey='nomos.map.v2';
export async function readViewerPreferences():Promise<MapViewSettings>{
 let local:MapViewSettings={};
 try{local=JSON.parse(localStorage.getItem(storageKey)??'{}')??{};}catch{}
 try{
   let saved=await callTool<MapViewSettings>(settingsTool,{action:'read'},AbortSignal.timeout(3000));
   // Older hosts kept the preset only in this browser. Fill absent keys without
   // replacing newer server preferences, even if a second viewer opens meanwhile.
   const fallback=mapAppearance(local);
   const missingBlend=Object.keys(fallback.blend??{}).some(key=>!Object.hasOwn(saved.blend??{},key));
   if(missingBlend||Object.keys(fallback).some(key=>saved[key as keyof MapViewSettings]===undefined)){
    try{
     saved=await callTool<MapViewSettings>(settingsTool,{action:'defaults',patch:fallback},AbortSignal.timeout(3000));
    }catch{/* Retain the local preset if the host is offline. */}
   }
   return {...fallback,...saved,blend:{...fallback.blend,...saved.blend}};
 }catch{}
 return local;
}
export function createViewerPreferenceWriter(read:()=>MapViewSettings,report:(message:string)=>void,signal?:AbortSignal){
 let timer:ReturnType<typeof setTimeout>|undefined, pending=Promise.resolve();
 function flush(){
  timer=undefined;
  const {camera,highlightCountry,highlightColor,soloHighlight,...settings}=read();
  const body=JSON.stringify(settings);
  try{localStorage.setItem(storageKey,body);}catch{}
  pending=pending.then(async()=>{
   await callTool(settingsTool,{action:'update',patch:settings});
  }).catch(()=>report('无法保存地图设置'));
 }
 function whenSaved(){
  if(timer!==undefined){clearTimeout(timer);flush();}
  return pending;
 }
 window.addEventListener('pagehide',whenSaved,{signal});
 signal?.addEventListener('abort',whenSaved,{once:true});
 return Object.assign(()=>{clearTimeout(timer);timer=setTimeout(flush,220);},{whenSaved});
}

export const initialView=readViewerPreferences;
export function mount({map,status,render,signal}:ExtensionContext){
 if(render)return;
 const save=createViewerPreferenceWriter(map.getView,status,signal);
 return {save,whenSaved:save.whenSaved};
}
