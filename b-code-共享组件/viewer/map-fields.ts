import {compileProvinceHistory} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {createHostMap,compilePartitions,claimed,admitted,controlled,controlLegend,landStyle} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';

// NOMOS-MAP-BLEND-010. Every mode inherits the atlas. Only historical
// province replacement and the legend require an explicit useMapFields().
export function bindMapFields(map:Pick<NomosMap,'prepareFrame'|'invalidate'>&Partial<Pick<NomosMap,'fields'|'pointLabels'>>,render:boolean,mode:string|null,
 mounted:()=>AbortSignal|undefined,status:(message:string)=>void,lifetime?:AbortSignal){
 let provinceOwner:AbortSignal|undefined;
 const polityPalette={claimed,controlled,admitted};
 const fields=map.fields??createHostMap((url,init)=>fetch(url,init)).fields;
 let controls:ReturnType<typeof compilePartitions>|undefined;
 let regional:ReturnType<typeof compileProvinceHistory>|undefined;
 let polityTask:Promise<void>|undefined,provinceTask:Promise<void>|undefined;
 function loadPolity(){
  return polityTask??=fields.polityPartitions.load(lifetime).then(series=>{
   controls=compilePartitions(series,polityPalette);
   map.invalidate();
  }).catch(e=>{polityTask=undefined;throw e;});
 }
 function loadProvinces(){
  return provinceTask??=fields.provinces.load(lifetime).then(series=>{
   regional=compileProvinceHistory(series.sources,map.pointLabels?.provinces,series);
   map.invalidate();
  }).catch(e=>{provinceTask=undefined;throw e;});
 }
 const remove=map.prepareFrame(frame=>{
  const signal=mounted();
  if(signal?.aborted)return;
  const useProvinces=signal?provinceOwner===signal:!(render&&mode);
  const day=frame.historyDate||'2000-01-01';
  if(useProvinces&&frame.borders&&!frame.provinceAtlas&&frame.historyDate){
   if(!provinceTask)void loadProvinces().catch(e=>{if(!lifetime?.aborted)status(e.message);});
   frame.provinceAtlas=regional?.(day);
  }
  if(!frame.regionFill)return;
  if(!polityTask)void loadPolity().catch(e=>{if(!lifetime?.aborted)status(e.message);});
  controls?.apply(frame,day);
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
   const paints=Array.from(controls!.paints);
   const usesControl=(source:(typeof paints)[number][0])=>!controls!.paints.get(source)?.palette&&source.inks.some(ink=>ink in polityPalette);
   const legends=Object.fromEntries(paints.map(([source,control])=>[control.owner,
    control.legend&&control.palette?Object.entries(control.legend).map(([ink,label])=>
     ['rgb('+control.palette![ink].rgb.join(',')+')',label] as const):usesControl(source)?controlLegend:[]]));
   return {...landStyle,legends,legend:paints.some(([source])=>usesControl(source))?controlLegend:[]};
  }
 };
}
