import type {PhotoAppearance} from '../contracts/country-photo.js';
import {normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {decodeCountriesBinary} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/country-directory.js';
import type {Bounds, FrameConfig, Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {EARTH_R,fitDeclarationOutlines,defaultSunsetAt,sunsetLongitudeForView,wrapLon} from '../../b-code-共享组件/media/src/globe-math.js';
import {photoOwnership,type PhotoCustomCountry,type PhotoEdit,type PhotoPolygons} from '../contracts/country-photo.js';

type CountryName=(iso:string,fallback:string)=>string;
const nomosFont = (size: number, weight: string | number = 400) =>
 `${weight} ${size}px Georgia, "Noto Serif SC", "Source Han Serif SC", "SimSun", serif`;

export async function readCountryCodes(origin:string,signal:AbortSignal){
 const response=await fetch(`${origin}/_engine/regions/codes`,{signal});
 if(!response.ok)throw Error(`国家目录读取失败（HTTP ${response.status}）`);
 const {countryCodes,territories={}}:{countryCodes:Record<string,string>;territories?:Record<string,{name:string;source:string;parent:string}>}=await response.json();
 return {countryCodes,territories};
}

export async function readHistoricalPhotoSnapshot(origin:string,date:string,signal:AbortSignal){
 const year=Number(date.slice(0,4));
 const query=new URLSearchParams({date,year:String(year),format:'bin'});
 const response=await fetch(`${origin}/_engine/regions/snapshot?${query}`,{signal});
 if(!response.ok)throw Error(`历史疆界读取失败（${date}，HTTP ${response.status}）`);
 return {date,year,data:decodeCountriesBinary(await response.arrayBuffer())};
}

export type HistoricalPhotoSnapshot=Awaited<ReturnType<typeof readHistoricalPhotoSnapshot>>;

function historicalPhotoCountry(snapshot:HistoricalPhotoSnapshot,id:string){
 const entry=snapshot.data.countries.find(c=>c.id===id);
 if(!entry)throw Error(`${snapshot.date} 的疆界中没有 ${id}`);
 const polygons:PhotoPolygons=entry.components.map(({first,count}:{first:number;count:number})=>entry.rings.slice(first,first+count));
 return {id,name:snapshot.data.aliases[id]||entry.name||id,bounds:entry.bounds as Bounds,polygons};
}

export interface CountryPhotoOptions {
 origin:string;
 country:string;
 historical?:HistoricalPhotoSnapshot;
 width:number;
 height:number;
 displayQuality?:number;
 appearance?:PhotoAppearance;
 dusk?:boolean;
 sunsetAt?:number;
 title?:string;
 titlePosition?:[number,number];
 elevationPath?:string;
 edits?:PhotoEdit[];
 customCountries?:PhotoCustomCountry[];
 signal?:AbortSignal;
}

export async function resolvePhotoSubject({origin,country,historical,edits=[],customCountries=[],signal}:
 Pick<CountryPhotoOptions,'origin'|'country'|'historical'|'edits'|'customCountries'|'signal'>,countryName:CountryName){
 const fetchSignal=signal
  ? AbortSignal.any([signal,AbortSignal.timeout(90_000)])
  : AbortSignal.timeout(90_000);
 const modern=historical?undefined:await readCountryCodes(origin,fetchSignal);
 const entries=historical?historical.data.countries.map(({id})=>[id,id] as const)
  :Object.entries(modern!.countryCodes);
 const directory=new Map(entries);
 const drafts=new Map(customCountries.map(({id,name})=>[id,name]));
 const resolveCountry=(key:string)=>{
  const id=directory.get(key)??(drafts.has(key)?key:undefined);
  if(!id)throw Error(`当前地图没有国家 ${key}`);
  return id;
 };
 const id=resolveCountry(country);
 const name=drafts.get(id)??modern?.territories[country]?.name??(historical?(historical.data.aliases[id]||historical.data.countries.find(c=>c.id===id)?.name||id):countryName(country,id));
 const photoEdits=edits.map(edit=>{
  const destination=resolveCountry(edit.destination);
  return edit.level===0?{...edit,source:resolveCountry(edit.source),destination}:{...edit,destination};
 });
 const ownership=photoOwnership(photoEdits);
 // A directory alias can share a base with the canonical code. Fetch that
 // footprint once, or duplicate rings cancel in the even-odd selection mask.
 const bases=new Map<string,string[]>();
 for(const [key,base] of entries)if((ownership.countries.get(base)??base)===id){
  const keys=bases.get(base)??[];
  keys.push(key);bases.set(base,keys);
 }
 const footprints=await Promise.all([...bases].map(async ([base,keys])=>{
  if(historical)return {iso:base,rings:historicalPhotoCountry(historical,base).polygons.flat()};
  for(const iso of keys){
   const response=await fetch(`${origin}/_engine/regions/footprint/${iso}`,{signal:fetchSignal});
   if(response.status===404)continue;
   if(!response.ok)throw Error(`${iso} 行政外缘读取失败（HTTP ${response.status}）`);
   return {iso,rings:(await response.json() as {rings:Point[][]}).rings};
  }
  throw Error(`${keys.join('/')} 行政外缘读取失败（HTTP 404）`);
 }));
 const addedRings=ownership.regions.filter(edit=>edit.destination===id).flatMap(edit=>edit.geometry.flat());
 const rings=[...footprints.flatMap(f=>f.rings),...addedRings];
 const bounds:Bounds=[Infinity,Infinity,-Infinity,-Infinity];
 for(const ring of rings)for(const [x,y] of ring){
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
 }
 if(!bounds.every(Number.isFinite)){
  throw Error(`${name} 尚无可拍照的领土`);
 }
 // ADM1 rasters can use either the territory code or its original parent.
 const baseIsos=new Set(footprints.map(f=>f.iso));
 for(const {iso} of footprints){
  const part=modern?.territories[iso];
  if(part)baseIsos.add(part.source);
 }
 return {bounds,rings,id,name,photoEdits,baseIsos:[...baseIsos],baseRings:rings.length-addedRings.length,
  parent:modern?.territories[country]?.parent};
}

export async function planCountryPhoto({
 origin,country,width,height,displayQuality,appearance,historical,dusk=false,sunsetAt=defaultSunsetAt,title:customTitle,titlePosition:[titleX,titleY]=[.06,.07],edits=[],customCountries=[],signal,
}:CountryPhotoOptions,countryName:CountryName){
 const {bounds,rings,id,name,photoEdits}=await resolvePhotoSubject({origin,country,historical,edits,customCountries,signal},countryName);
 let [west, south, east, north] = bounds;
 if (east <= west || north <= south) throw Error(`${country} 的平面投影范围无效`);
 // A Pacific-centred frame keeps both ends of the Aleutian chain together.
 if(!dusk&&east-west>Math.PI*EARTH_R){
  let left=Infinity,right=-Infinity;
  for(const ring of rings)for(const [x] of ring){
   const shifted=x<0?x+2*Math.PI*EARTH_R:x;
   left=Math.min(left,shifted);right=Math.max(right,shifted);
  }
  if(right-left<east-west){west=left;east=right;}
 }
 const flatCamera = {
  x: wrapLon((west+east)/(2*EARTH_R))*EARTH_R, y: (south + north) / 2,
  scale: Math.max((east - west) / width, (north - south) / height) * 1.16,
 };
 const {highlight=appearance===undefined,...view}=appearance??{};
 let globePitch=dusk?0:view.globePitch??0;
 const points=dusk||view.projection==='globe'?rings.flat():undefined;
 const fit=()=>points&&fitDeclarationOutlines(points,{width,height,globe:true,pitch:globePitch*Math.PI/180},0,true);
 let globeCamera=fit();
 if(!globeCamera&&globePitch){globePitch=0;globeCamera=fit();}
 if(!globeCamera&&dusk)throw Error(`${country} 的全部疆域无法同时纳入当前球面画幅`);
 const camera=globeCamera??flatCamera;
 const config: FrameConfig & {camera:typeof camera} = {
  ...view,
  width, height, camera, globePitch, projection: globeCamera ? 'globe' : 'flat',
  displayQuality: normalizeDisplayQuality(displayQuality),
  contourDetail: view.contourDetail??true,
  ...(dusk ? {globeLighting: 'solar', sunLon: sunsetLongitudeForView(camera, width, height, sunsetAt * 2 - 1)} : {}),
  regionTimeline: Boolean(historical), regionYear:historical?.year,
  ...(highlight?{highlightCountry:id,highlightColor:[171,146,91] as [number,number,number]}:{}),
  hideCornerHud: true, hideSituationHud: true, hideEventBar: true,
 };
 const title = customTitle ?? (historical?`${name} · ${historical.date}`:name);
 const titleSize = Math.min(width, height) * .054;
 const titleFont = nomosFont(titleSize, 600);
 const photoDate=historical?.date;
 // Chromium clamps default WebGL drawing buffers by pixel area as well as by side length.
 const maxWidth = Math.floor(5760 * 5760 / height), overlap = 128;
 const count = width <= maxWidth ? 1 : Math.ceil(width / (maxWidth - overlap * 2));
 const strips = Array.from({length: count}, (_, i) => {
  const x0 = Math.round(width * i / count), x1 = Math.round(width * (i + 1) / count);
  const left = Math.max(0, x0 - overlap), right = Math.min(width, x1 + overlap);
  const frame: FrameConfig = {...config, width: right - left};
  if (count > 1) {
   frame.stillStrip = {x: left, fullWidth: width};
   if (!globeCamera) frame.camera = {...camera, x: camera.x + ((left + right - width) / 2) * camera.scale};
  }
  return {frame, x0, x1, left};
 });
 const customNames=Object.fromEntries(customCountries.map(c=>[c.id,c.name]));
 return {config,strips,title,titleFont,titleSize,titleX,titleY,photoEdits,photoDate,customNames};
}
export type PhotoPlan=Awaited<ReturnType<typeof planCountryPhoto>>;
