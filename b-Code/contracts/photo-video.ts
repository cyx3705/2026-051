import type {Camera,Point} from '../src/engine-types.js';
import type {PhotoEdit} from './country-photo.js';
import {fitDeclarationOutlines} from '../src/globe-math.js';
import {GlobeCamera,DEG,RAD,SOLAR_DECLINATION,mercatorToLonLat,wrapLon} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {DISPLAY_QUALITY_MIN,DISPLAY_QUALITY_MAX} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';

export const videoPath='/country-photo/video';
export const photoFilm={width:2560,height:1440,fps:60,duration:60};

// Each step adds one native layer. The political map trades the economy field for national colours.
export const stages=['blank','terrain','water','landscape','economy','cities','divisions','complete'] as const;
export type Stage=typeof stages[number];
export type Chapter=Exclude<Stage,'blank'|'complete'>;
export const layerNames:Record<Exclude<Stage,'complete'>,string>={
 blank:'白地',terrain:'地形',water:'水文',landscape:'景观',economy:'经济',cities:'城市',divisions:'区划',
};
export function filmLayers(stage:Stage){
 const at=stages.indexOf(stage);
 const visible=(layer:Stage)=>at>=stages.indexOf(layer);
 return {
  height:visible('terrain'),water:visible('water'),landscape:visible('landscape'),
  economy:visible('economy')&&stage!=='complete',cities:visible('cities'),
  borders:visible('divisions'),regionFill:stage==='complete',
  traffic:false,divides:false,events:false,terrainPrediction:false as const,
 };
}
export interface CountryProfile {
 name:string;
 nativeName:string;
 stripes:string[];
 flagImage?:string;
 vertical?:boolean;
 introduction:string[];
 chapters:Record<Chapter,string[]>;
}
export interface FilmCity {name:string;lon:number;lat:number}
export interface PhotoFilmScene {
 profile?:CountryProfile;
 photoEdits?:PhotoEdit[];
 subjectId?:string;
 baseRings?:number;
 rings:Point[][];
 displayQuality:number;
}
export const germany:CountryProfile={
 name:'德国',nativeName:'Deutschland',stripes:['#000000','#DD0000','#FFCE00'],
 introduction:['德意志联邦共和国位于中欧，','北临北海和波罗的海，与九国接壤。'],
 chapters:{
  terrain:['北德平原向南过渡到中部山地。','东部的易北河切穿砂岩高地，','两岸石峰林立。南部的楚格峰','海拔 2,962 米，是德国最高峰。'],
  water:['莱茵河和易北河都流入北海。','美因河－多瑙河运河连通两大水系，','船舶可从北海一路驶向黑海。','德国水资源总体充足，部分地区','在干旱的夏季仍会缺水。'],
  landscape:['德国西南部的黑森林里，','云杉、冷杉和山毛榉混生。','东北部的吕根岛上，亚斯蒙德','国家公园的古山毛榉林一直延伸到','波罗的海边的白垩崖顶。'],
  economy:['2025 年，德国经济实际增长 0.2%。','GDP 约 4.47 万亿欧元，','人均 GDP 约 5.35 万欧元。','汉堡人均最高，约 9.02 万欧元。','萨克森－安哈尔特州人均最低，','约为 3.85 万欧元。'],
  cities:['首都柏林是联邦政府所在地。','北部的汉堡港通过易北河连接北海。','欧洲央行总部设在美因河畔的','法兰克福。再往南，慕尼黑是','巴伐利亚州的首府。'],
  divisions:['德国由 16 个联邦州组成。','其中柏林、汉堡和不来梅各自成州。'],
 },
};
export function parsePhotoVideo(input:unknown){
 if(!input||typeof input!=='object'||!('country' in input)||input.country!=='DEU'||
    'date' in input||'edits' in input||'customCountries' in input)throw Error('视频样片仅支持未改界的 2000 年基准德国');
 const quality='displayQuality' in input?input.displayQuality:1;
 if(typeof quality!=='number'||!Number.isFinite(quality)||quality<DISPLAY_QUALITY_MIN||quality>DISPLAY_QUALITY_MAX)
  throw Error('细节显示精度无效');
 return {country:input.country,displayQuality:quality};
}

const moveSeconds=3.5;
const explainStart=moveSeconds+3.5;
const restoreStart=photoFilm.duration-moveSeconds-2;
// Signed distance to the terminator is Earth radius times solar elevation.
export const filmMinSunElevationDeg=9;
export function filmSunLongitude(border:Point[]){
 if(!border.length)throw Error('缺少国境，无法确定日照');
 const anchor=mercatorToLonLat(...border[0]).lon;
 const sinD=Math.sin(SOLAR_DECLINATION),cosD=Math.cos(SOLAR_DECLINATION);
 // Intersect the permitted solar longitude intervals for all border points.
 // Pick the western end to preserve the direction of afternoon light.
 function range(elevation:number){
  const threshold=Math.sin(elevation);
  let west=-Infinity,east=Infinity;
  for(const [x,y] of border){
   const {lon,lat}=mercatorToLonLat(x,y);
   const cosine=(threshold-Math.sin(lat)*sinD)/(Math.cos(lat)*cosD);
   if(cosine>1)return;
   if(cosine<=-1)continue;
   const hour=Math.acos(cosine);
   const center=anchor+wrapLon(lon-anchor);
   west=Math.max(west,center-hour);
   east=Math.min(east,center+hour);
   if(west>east)return;
  }
  return Number.isFinite(west)?west:anchor;
 }
 const target=filmMinSunElevationDeg*DEG;
 let sun=range(target);
 if(sun===undefined){
  // Fixed solar declination can make the requested margin impossible near
  // the poles or across wide territories. Maximise the minimum elevation.
  let low=-Math.PI/2,high=target;
  sun=anchor;
  for(let i=0;i<24;i++){
   const mid=(low+high)/2;
   const candidate=range(mid);
   if(candidate===undefined)high=mid;
   else{low=mid;sun=candidate;}
  }
 }
 return wrapLon(sun)*RAD;
}
export function filmCamera(rings:Point[][]):Camera{
 const {width,height}=photoFilm;
 const fit=fitDeclarationOutlines(rings.flat(),{width:width*.66,height,globe:true},0,true);
 if(!fit)throw Error('当前国土无法完整纳入球面镜头');
 // Move the aim point west on the globe, keeping the subject to the right of the card.
 const globe=new GlobeCamera();
 globe.pitch=0;
 globe.syncFromMercator(fit);
 const center=globe.unproject(width*.36,height/2,globe.frame(width,height));
 if(!center.hit)throw Error('球面镜头无法对准该国');
 return {x:center.x,y:center.y,scale:fit.scale};
}
type Cue={start:number;stage:Stage;duration:number;mode:'opening'|'peel'|'explain'|'restore'};
const cues:Cue[]=[
 {start:0,stage:'complete',duration:0,mode:'opening'},
 ...stages.slice(0,-1).reverse().map((stage,i)=>({start:(moveSeconds*photoFilm.fps+27*i)/photoFilm.fps,stage,duration:.36,mode:'peel' as const})),
 {start:explainStart,stage:'terrain',duration:1,mode:'explain'},
 {start:15.5,stage:'water',duration:1,mode:'explain'},
 {start:24,stage:'landscape',duration:1,mode:'explain'},
 {start:32,stage:'economy',duration:1,mode:'explain'},
 {start:41.5,stage:'cities',duration:1,mode:'explain'},
 {start:50,stage:'divisions',duration:1,mode:'explain'},
 {start:restoreStart,stage:'complete',duration:1.2,mode:'restore'},
];
function ease(t:number){
 t=Math.min(1,Math.max(0,t));
 return t*t*t*(10+t*(6*t-15));
}

// Move the aim point on a shallow arc, countering the orbit's vertical drift.
// Offsets are fractions of the settled viewport in projected metres.
export function filmShot(base:Camera,time:number){
 const edge=Math.min(time,photoFilm.duration-time);
 const u=ease(1-edge/moveSeconds);
 if(!u)return {camera:base,pitch:0,bearing:0};
 const camera={
  x:base.x+base.scale*photoFilm.width*.027*u,
  y:base.y-base.scale*photoFilm.height*(.028*u+.048*u*(1-u)),
  scale:base.scale*1.055**u,
 };
 return {camera,pitch:10*u,bearing:-6*u};
}

export function filmFrame(time:number){
 const t=Math.max(0,Math.min(time,photoFilm.duration));
 let i=0;
 while(i+1<cues.length&&t>=cues[i+1].start)i++;
 const {start,stage,duration,mode}=cues[i];
 const previous=cues[Math.max(0,i-1)].stage;
 const elapsed=t-start;
 const blend=duration?ease(elapsed/duration):1;
 const edge=Math.min(t,photoFilm.duration-t);
 // Keep one lower frame on screen. Only its contents turn over between cues.
 const card=ease((t-moveSeconds+1.3)/1.2)*ease((photoFilm.duration-moveSeconds-t)/1.2);
 const noteOpacity=ease((t-moveSeconds)/.38)*ease((restoreStart+.8-t)/.8);
 const resize=mode==='explain'?ease((elapsed-.1)/.72):1;
 const roll=mode==='peel'&&previous!=='complete'?ease(elapsed/.24):1;
 const previousOpacity=mode==='explain'?ease(1-elapsed/.42):
  mode==='restore'?1:1-roll;
 // Let the small title frame open far enough for full lines before fading them in.
 const textStart=previous==='blank' ? .64 : .48;
 const textOpacity=mode==='explain'?ease((elapsed-textStart)/(1-textStart)):mode==='peel'?roll:0;
 return {stage,previous,blend,mode,card,noteOpacity,resize,previousOpacity,textOpacity,
  hudTime:2.45*Math.min(edge/moveSeconds,1)};
}

// The reading pauses repeat identical frames. Encode every timestamp but capture each hold just once.
export function filmHold(time:number){
 const f=filmFrame(time);
 if(f.mode==='explain'&&f.blend===1&&f.resize===1&&f.previousOpacity===0&&f.textOpacity===1)return f.stage;
}
