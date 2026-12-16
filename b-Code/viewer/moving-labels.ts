import type {CityStamp} from '../../../2026-052-NomosCore/b-code-图引擎/src/city-surface.js';
// Use a common world anchor for both layouts. Only opacity changes during
// a handoff: projecting two rasterised frames would leave doubled text.
export function mixStamps(a:CityStamp[],b:CityStamp[],t:number){
 const fade=t*t*(3-2*t);
 const stamps=new Map<string,CityStamp>();
 for(const [rows,weight] of [[a,1-fade],[b,fade]] as const){
  if(!weight)continue;
  for(const stamp of rows){
   const key=stamp.x+','+stamp.y;
   const old=stamps.get(key);
   if(old)old.alpha+=stamp.alpha*weight;
   else stamps.set(key,{...stamp,alpha:stamp.alpha*weight});
  }
 }
 return [...stamps.values()];
}
