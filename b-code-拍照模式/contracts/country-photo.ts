import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import type {RegionLineSource} from '../../../2026-052-NomosCore/b-code-图引擎/src/types.js';
import {mapAppearance,type MapAppearance} from '../../b-code-共享组件/media/contracts/map-appearance.js';
import type {MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';

const ranges={globePitch:[0,62],sunLon:[-180,180],phaseShift:[-.5,.5],bendScale:[0,100],
 bendStrength:[0,4],fractalIntensity:[0,2],sourceStrength:[0,1]} as const;
const switches=['grid','globeAtmosphere','terrainFractal','contourDetail','crossSamples'] as const;
const layerKeys=['height','landscape','economy','population','ethnicity','water','borders','regionFill',
 'cities','divides','traffic','events'] as const;
export type PhotoAppearance=MapAppearance&Pick<MapViewSettings,'projection'|'globeLighting'|keyof typeof ranges|typeof switches[number]>&{
 layers?:Partial<Record<typeof layerKeys[number],boolean>>;
 highlight?:boolean;
};

// Whole-country framing owns the camera and selection. Preserve explicit false and zero settings.
export function photoAppearance(value:unknown):PhotoAppearance{
 const out:PhotoAppearance=mapAppearance(value);
 if(!value||typeof value!=='object')return out;
 const v=value as Record<string,unknown>;
 if(v.projection==='flat'||v.projection==='globe')out.projection=v.projection;
 if(v.globeLighting==='solar'||v.globeLighting==='studio')out.globeLighting=v.globeLighting;
 for(const k of [...switches,'highlight'] as const)if(typeof v[k]==='boolean')out[k]=v[k];
 for(const k of Object.keys(ranges) as (keyof typeof ranges)[]){
  const n=v[k],[min,max]=ranges[k];
  if(typeof n==='number'&&Number.isFinite(n))out[k]=Math.max(min,Math.min(max,n));
 }
 if(v.layers&&typeof v.layers==='object'){
  const layers=v.layers as Record<string,unknown>;
  out.layers={};
  for(const k of layerKeys)if(typeof layers[k]==='boolean')out.layers[k]=layers[k];
 }
 return out;
}

export const countryPhotoEndpoint='/country-photo';
export const photoSelectionEndpoint=countryPhotoEndpoint+'/video/selection';
export interface SelectionInfo {selection:string;date?:string;name:string;updated:number;count:number;draft:boolean}
export interface SavedSelection {
 country:string;date?:string;size:string;customCountries:PhotoCustomCountry[];edits:PhotoEdit[];displayQuality?:number;
}
export const countryPhotoAreasEndpoint=countryPhotoEndpoint+'/areas';

// Core can carry an explicit calendar date for the modern baseline.
// Only dated snapshots use historical IDs instead of ISO country codes.
export function photoSnapshotDate(timeline:boolean,day?:string|null){
 if(!timeline||!day)return undefined;
 return day.length===4?day+'-01-01':day;
}

export const countryPhotoSizes={
 standard:[2160,2400],
 large:[3686,4096],
 maximum:[7372,8192],
} as const;

export const defaultCountryPhotoSize='large';

export interface CountryPhotoCountry {
 iso?:string;
 parent?:string;
 id:string;
 name:string;
}

export type CountryPhotoSnapshot=
 | {date?:undefined;countries?:undefined}
 | {date:string;countries:CountryPhotoCountry[]};

export type PhotoPoint=[number,number];
export type PhotoPolygons=PhotoPoint[][][];
interface AdministrativeLinework {
 coverage:{lon:number;lat:number;radius:number};
 source?:RegionLineSource;
 reference:number[];
 province:number[];
 county:number[];
 datedCounty?:number[];
}
export type PhotoLevel=1|2;
export interface PhotoAreaSelection {point:PhotoPoint;linework:AdministrativeLinework;level?:PhotoLevel}
export interface PhotoArea {level:1|2;geometry:PhotoPolygons}
export type PhotoRegionEdit = PhotoArea & {destination:string;lineSource?:RegionLineSource};
export type PhotoEdit = PhotoRegionEdit | {level:0;source:string;destination:string};
export interface PhotoCustomCountry {id:string;name:string}

const validCode=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z]{3}$/.test(value);
export const isCustomPhotoCountry=(value:unknown):value is string=>typeof value==='string'&&/^photo-[a-f0-9]{32}$/.test(value);
export function photoCountryName(value:unknown){
 const name=typeof value==='string'?value.trim():'';
 if(!name||name.length>48||/[\u0000-\u001f\u007f]/.test(name))throw Error('请输入 1 到 48 个字的国家名称');
 return name;
}
const validCountry=(value:unknown,date?:string):value is string=>date
 ?typeof value==='string'&&value.length>0&&value.length<=256
 :validCode(value);
const validCoordinate=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=20_100_000;
const validPoint=(value:unknown):value is PhotoPoint=>Array.isArray(value)&&value.length===2&&value.every(validCoordinate);
const validRing=(value:unknown):value is PhotoPoint[]=>Array.isArray(value)&&value.length>=4&&value.every(validPoint)&&
 value[0][0]===value[value.length-1][0]&&value[0][1]===value[value.length-1][1];
const validPolygons=(value:unknown):value is PhotoPolygons=>Array.isArray(value)&&value.length>0&&
 value.every(polygon=>Array.isArray(polygon)&&polygon.length>0&&polygon.every(validRing));
const validLine=(value:unknown):value is number[]=>Array.isArray(value)&&value.length%4===0&&value.every(validCoordinate);

export function parsePhotoArea(input:unknown):PhotoAreaSelection{
 if(!input||typeof input!=='object'||!('point' in input)||!validPoint(input.point)||
    !('linework' in input)||!input.linework||typeof input.linework!=='object'){
  throw Error('线图选点无效');
 }
 const lines=input.linework as Partial<AdministrativeLinework>;
 const bounds=lines.coverage;
 if(!bounds||![bounds.lat,bounds.lon,bounds.radius].every(value=>Number.isFinite(value)&&Math.abs(value)<=Math.PI+.000001)||
    bounds.radius<=0||!validLine(lines.reference)||!validLine(lines.province)||!validLine(lines.county)||
    (lines.datedCounty!==undefined&&!validLine(lines.datedCounty)))throw Error('尚无有效的省县边线');
 const level='level' in input?input.level:undefined;
 if(level!==undefined&&level!==1&&level!==2)throw Error('行政区层级无效');
 return {point:input.point,linework:{coverage:bounds,reference:lines.reference,province:lines.province,
  county:lines.county,...(lines.datedCounty?.length?{datedCounty:lines.datedCounty}:{})},
  ...(level===1||level===2?{level}:{})};
}

export function parsePhotoDate(value:unknown){
 if(value===undefined)return;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number(value.slice(0,4))>=2000){
  throw Error('拍照历史日期无效');
 }
 const date=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw Error('拍照历史日期无效');
 return value;
}

export function parsePhotoEdits(input:unknown,date?:string,customIds:ReadonlySet<string>=new Set()):PhotoEdit[]{
 if(!Array.isArray(input))throw Error('行政区调整列表无效');
 const valid=(value:unknown):value is string=>isCustomPhotoCountry(value)?customIds.has(value):validCountry(value,date);
 return input.map(edit=>{
  if(edit?.level===0){
   if(!valid(edit.source)||!valid(edit.destination)||edit.source===edit.destination)throw Error('全国并入的来源或接收国家无效');
   return {level:0,source:edit.source,destination:edit.destination};
  }
  if(!edit||(edit.level!==1&&edit.level!==2)||!valid(edit.destination)||
     !validPolygons(edit.geometry))throw Error('行政区轮廓、层级或接收国家无效');
  const {lineSource}=edit;
  if(lineSource!==undefined&&(!lineSource||!Number.isFinite(lineSource.scale)||lineSource.scale<1||lineSource.scale>8000||
    ![1,75,400].includes(lineSource.detail)||!Number.isFinite(lineSource.quality)||lineSource.quality<.25||lineSource.quality>4)){
   throw Error('省县边线精度无效');
  }
  return {destination:edit.destination,level:edit.level,geometry:edit.geometry,
   ...(lineSource?{lineSource:{scale:lineSource.scale,detail:lineSource.detail,quality:lineSource.quality}}:{})};
 });
}

export function parseCountryPhotoRequest(input:unknown){
 if(!input||typeof input!=='object')throw Error('拍照参数无效');
 const date=parsePhotoDate('date' in input?input.date:undefined);
 const customCountries:PhotoCustomCountry[]=[];
 const customIds=new Set<string>();
 if('customCountries' in input){
  if(!Array.isArray(input.customCountries))throw Error('新建国家列表无效');
  for(const item of input.customCountries){
   if(!isCustomPhotoCountry(item?.id)||customIds.has(item.id))throw Error('新建国家标识无效');
   customCountries.push({id:item.id,name:photoCountryName(item.name)});
   customIds.add(item.id);
  }
 }
 if(!('country' in input)||(isCustomPhotoCountry(input.country)?!customIds.has(input.country):!validCountry(input.country,date)))throw Error(date?'请选择有效的历史政权':'请选择有效的三字母国家代码或新建国家');
 if(!('size' in input)||typeof input.size!=='string'||!Object.hasOwn(countryPhotoSizes,input.size)){
  throw Error('请选择支持的图片尺寸');
 }
 const [width,height]=countryPhotoSizes[input.size as keyof typeof countryPhotoSizes];
 const edits='edits' in input?parsePhotoEdits(input.edits,date,customIds):[];
 const displayQuality='displayQuality' in input?input.displayQuality:undefined;
 if(displayQuality!==undefined&&(typeof displayQuality!=='number'||!Number.isFinite(displayQuality)||
    displayQuality<DISPLAY_QUALITY_MIN||displayQuality>DISPLAY_QUALITY_MAX))throw Error('细节显示精度无效');
 return {country:input.country as string,width,height,edits,date,...(customCountries.length?{customCountries}:{}),
  ...('appearance' in input?{appearance:photoAppearance(input.appearance)}:{}),
  ...(displayQuality!==undefined?{displayQuality}:{})};
}

const ownershipCache=new WeakMap<readonly PhotoEdit[],{length:number;countries:Map<string,string>;regions:PhotoRegionEdit[]}>();
export function photoOwnership(edits:readonly PhotoEdit[]){
 const cached=ownershipCache.get(edits);
 if(cached&&cached.length===edits.length)return cached;
 const countries=new Map<string,string>();
 const regions:PhotoRegionEdit[]=[];
 for(let i=edits.length-1;i>=0;i--){
  const edit=edits[i];
  const destination=countries.get(edit.destination)??edit.destination;
  if(edit.level===0)countries.set(edit.source,destination);
  else regions.push({...edit,destination});
 }
 const result={length:edits.length,countries,regions:regions.reverse()};
 ownershipCache.set(edits,result);
 return result;
}

export function countryPhotoFilename(country:string,width:number,height:number,date?:string){
 return `${date?'history-'+date:country}-${width}x${height}.png`;
}
