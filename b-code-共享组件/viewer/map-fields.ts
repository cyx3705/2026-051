import {compileProvinceHistory,type ProvinceHistory} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {compilePolityField,claimed,admitted,controlled,controlLegend,landStyle,type FieldSource} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';

// NOMOS-MAP-BLEND-010. Every mode inherits the atlas. Only historical
// province replacement and the legend require an explicit useMapFields().
export function bindMapFields(map:Pick<NomosMap,'prepareFrame'|'invalidate'>&Partial<Pick<NomosMap,'pointLabels'>>,render:boolean,mode:string|null,
 mounted:()=>AbortSignal|undefined,status:(message:string)=>void,lifetime?:AbortSignal){
 let provinceOwner:AbortSignal|undefined;
 const polityPalette={claimed,controlled,admitted};
 let control:ReturnType<typeof compilePolityField>|undefined;
 let usesControl=false;
 let regional:ReturnType<typeof compileProvinceHistory>|undefined;
 let polityTask:Promise<void>|undefined,provinceTask:Promise<void>|undefined;
 async function fieldPackage<T>(name:string,accept:(data:T)=>void){
  const response=await fetch('/api/map/'+name,{signal:lifetime});
  if(response.status===204)return;
  if(!response.ok)throw Error('读取地图数据失败 '+name+' '+response.status);
  accept(await response.json());
  map.invalidate();
 }
 function loadPolity(){
  return polityTask??=fieldPackage<FieldSource>('polity-subdivision',
   data=>{
    control=compilePolityField(data,polityPalette);
    usesControl=data.inks.some(ink=>ink in polityPalette);
   });
 }
 function loadProvinces(){
  return provinceTask??=fieldPackage<ProvinceHistory>('province-history',
   data=>{regional=compileProvinceHistory(data,map.pointLabels?.provinces);});
 }
 const remove=map.prepareFrame(frame=>{
  const signal=mounted();
  if(signal?.aborted)return;
  const useProvinces=signal?provinceOwner===signal:!(render&&mode);
  // Match the modern country snapshot even for an explicit post-2000 date.
  const day=frame.historyDate&&frame.historyDate<'2000'?frame.historyDate:'2000-01-01';
  if(useProvinces&&frame.borders&&!frame.provinceAtlas&&frame.historyDate){
   if(!provinceTask)void loadProvinces().catch(e=>{if(!lifetime?.aborted)status(e.message);});
   frame.provinceAtlas=regional?.(day);
  }
  if(!frame.regionFill||frame.politySubdivision)return;
  if(!polityTask)void loadPolity().catch(e=>{if(!lifetime?.aborted)status(e.message);});
  if(!control)return;
  const field=control.at(day);
  if(frame.polityPigments?.[field.owner])return;
  if(control.base)frame.polityPigments={...frame.polityPigments,[field.owner]:control.base};
  frame.politySubdivision=field;
 });

 if(lifetime)lifetime.addEventListener('abort',remove,{once:true});
 const load=()=>Promise.all([loadPolity(),loadProvinces()]);
 return {
  // Offline callers may change the date and switches at the very first
  // renderFrame call. Do not publish a partially initialized map.
  ready:render?(mode?loadPolity():load()):undefined,
  async use(signal:AbortSignal){
   signal.throwIfAborted();
   provinceOwner=signal;
   await load();
   signal.throwIfAborted();
   map.invalidate();
   return {...landStyle,legend:usesControl?controlLegend:[]};
  }
 };
}
