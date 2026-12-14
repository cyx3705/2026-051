import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/nomos-map.js';
import {DEG,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {countryAt} from './country-at.js';
import {coastalOwner,photoCapitals,photoCitiesPath,type PhotoCity} from '../contracts/photo-capitals.js';
import type {PhotoEdit} from '../contracts/country-photo.js';
import {photoMap} from './photo-map.js';

export async function loadPhotoCities(map:NomosMap,apiBase:string,date:string|null|undefined,signal:AbortSignal){
 const day=date?.length===4?date+'-01-01':date||'2000-01-01';
 const res=await fetch(apiBase+photoCitiesPath+'?date='+encodeURIComponent(day),{signal});
 if(!res.ok)throw Error('城市场读取失败，请检查拍照服务');
 const catalog:PhotoCity[]=await res.json();
 const year=Number(day.slice(0,4));
 // Use the same packed coastlines as the visible map, including dated borders.
 if(catalog.some(c=>!c.owner)){
  const data=await map.renderer.countries();
  const lookup=(x:number,y:number)=>countryAt(data,year<2000,x,y);
  for(const c of catalog)if(!c.owner)c.owner=coastalOwner(c.x,c.y,lookup);
 }
 return {year,catalog};
}

export function applyPhotoCities(map:NomosMap,data:Awaited<ReturnType<typeof loadPhotoCities>>,
 edits?:readonly PhotoEdit[],subject?:string,capital?:{lon:number;lat:number}){
 const preferred=capital&&subject?{country:subject,...lonLatToMercator(capital.lon*DEG,capital.lat*DEG)}:undefined;
 const {rows,promoted}=photoCapitals(data.catalog,photoMap(edits)?.ownerAt,preferred);
 map.renderer.cities.setCityRoster(data.year,rows,promoted);
}
