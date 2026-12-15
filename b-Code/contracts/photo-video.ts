import type {Diplomacy,DiplomacyMap} from './diplomacy.js';
import {settlementName} from '../../../2026-052-NomosCore/b-code-图引擎/src/settlement-names.js';
import type {Camera,Point} from '../src/engine-types.js';
import type {PhotoEdit} from './country-photo.js';
import {blendLimits,type FieldBlend} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/field-blend.js';
import {fitDeclarationOutlines} from '../src/globe-math.js';
import {GlobeCamera,DEG,RAD,SOLAR_DECLINATION,mercatorToLonLat,lonLatToMercator,EARTH_R,wrapLon} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export const videoPath='/country-photo/video';
export const photoFilm={width:2560,height:1440,fps:60};
export const filmColumn={x:37,width:920};
export const filmMapLeft=filmColumn.x+filmColumn.width+25;

// Chapter flags describe the subject inside its final outline. Diplomacy
// replaces the whole frame with the relationship palette.
export const chapters=['terrain','water','landscape','divisions','population','ethnicity','economy','cities','diplomacy'] as const;
// The first sweep removes only domestic political colour. Diplomacy is a
// full-frame map reserved for its own chapter, never an opening overlay.
const peelStages=['polity',...chapters.filter(stage=>stage!=='diplomacy').reverse(),'blank'] as const;
export const stages=['blank',...chapters,'polity','complete'] as const;
export type Stage=typeof stages[number];
export type Chapter=typeof chapters[number];
export const layerNames:Record<Exclude<Stage,'complete'>,string>={
 polity:'政权',
 blank:'白地',terrain:'地形',water:'水文',landscape:'景观',economy:'经济',cities:'城市',diplomacy:'外交',divisions:'区划',population:'人口',ethnicity:'民族',
};
export function filmLayers(stage:Stage){
 const at=stages.indexOf(stage);
 const visible=(layer:Stage)=>at>=stages.indexOf(layer);
 return {
  height:visible('terrain'),water:visible('water'),landscape:visible('landscape'),
  economy:stage==='economy'||stage==='cities',cities:stage==='cities'||stage==='complete'||stage==='polity',
  borders:visible('divisions'),population:stage==='population',ethnicity:stage==='ethnicity',regionFill:stage==='complete'||stage==='diplomacy',
  traffic:false,divides:false,events:false,terrainPrediction:false as const,
 };
}
// Paint the surrounding map independently of the chapter being peeled.
// City labels are composited once, after clipping the subject.
export function filmBackdropLayers(){
 return {...filmLayers('complete'),cities:false};
}
// Adjust the current subject pass only. Respect disabled layers and leave
// the saved preset, the surrounding countries and the next chapter intact.
const emphasis:Partial<Record<Stage,Partial<FieldBlend>>>={
 terrain:{height:1.9},water:{water:2,height:.55},landscape:{landscape:2,water:.45,height:.65},
 divisions:{borders:2,water:.3,landscape:.44,height:.42},
 population:{population:2,borders:.23,water:.48,height:.45,landscape:.22},
 ethnicity:{ethnicity:2,borders:.36,water:.4,height:.42,landscape:.26},
 economy:{economy:2,borders:.24,water:.4,height:.5,landscape:.24},
 cities:{cities:1.6,economy:.4,borders:.38,height:.7,landscape:.6},diplomacy:{regionFill:1.5,height:.55},
};
export function chapterBlend(blend:FieldBlend,stage:Stage){
 const factors=emphasis[stage];
 if(!factors)return blend;
 const result={...blend};
 for(const key of Object.keys(factors) as (keyof FieldBlend)[]){
  result[key]=Math.min(blendLimits[key],blend[key]*factors[key]!);
 }
 return result;
}
export interface FilmCity {name:string;lon:number;lat:number}
export interface CityStats {
 year:number;worldCount?:number;
 top:(FilmCity & {population:number;worldRank?:number})[];
}
export interface FilmMarker extends FilmCity {detail:string}
export type FilmMarkers=Record<Chapter,FilmMarker[]>;
export type TerrainKind='平原'|'丘陵'|'山地'|'高原';
export interface TerrainShare {name:TerrainKind;percent:number}
export type LandscapeKind='水域'|'林地'|'湿生植被'|'农田'|'建设用地'|'裸地'|'冰雪'|'草灌地';
export interface LandscapeShare {name:LandscapeKind;percent:number}
export interface FilmRiver {name:string;km:number;international:boolean;riverId?:string;lon?:number;lat?:number;flowCms?:number}
export interface FilmRiverFlow {name:string;lon:number;lat:number;flowCms:number}
export interface DivisionTotal {id:string;iso:string;name:string;population:number;areaKm2:number}
export interface RegionalEconomy extends DivisionTotal {
 percent:number;
 perCapitaIndex?:number;
}
export interface EconomyRanking {
 top:RegionalEconomy[];weakest:RegionalEconomy;
 highestPerCapita?:RegionalEconomy;
 coverage:number;count:number;
}
export interface NationalArea {
 areaKm2:number;rank:number;sample:number;
 comparison:{iso:string;name:string;areaKm2:number};
}
export interface NationalGdp {
 year:number;usd:number;population:number;perCapitaUsd:number;
 rank:number;perCapitaRank:number;sample:number;perCapitaSample:number;
 comparison:{iso:string;name:string;usd:number};basis:'field'|'verified';
}
export interface DivisionStats {
 population?:number;
 year:number;top:DivisionTotal[];areaTop:DivisionTotal[];largest:DivisionTotal;areaCoverage:number;populationCoverage:number;
 economy?:EconomyRanking;
}
export interface EthnicRegion extends FilmCity {
 id:number;iso?:string;area:string;color?:string;parts:{rings:Point[][]}[];
}
export type EthnicContext=FilmCity & {kind:'heg'|'statewide';color?:string};
export interface EthnicGroup {
 name:string;percent:number;color?:string;lon?:number;lat?:number;regionIds?:number[];
}
export interface EthnicChart {
 censusScope?:string;
 basis:'un'|'government'|'undivided'|'fiction';
 groups:EthnicGroup[];year?:number;source?:string;reason?:string;
}
export interface CountryProfile {
 diplomacy?:Diplomacy;
 ethnicity?:EthnicChart;
 cityStats?:CityStats;
 divisionStats?:DivisionStats;
 nationalGdp?:NationalGdp;
 nationalArea?:NationalArea;
 rivers:FilmRiver[];
 riverEstimated?:boolean;
 maxFlow?:FilmRiverFlow;
 terrainShares?:TerrainShare[];
 landscapeShares?:LandscapeShare[];
 markers:FilmMarkers;
 name:string;
 nativeName:string;
 stripes:string[];
 flagImage?:string;
 vertical?:boolean;
 introduction:string[];
 chapters:Record<Chapter,string[]>;
}
export interface PhotoFilmScene {
 customNames?:Record<string,string>;
 subjectLabel?:{name:string;nativeName?:string};
 diplomacyMap?:DiplomacyMap;
 diplomacyReference?:Diplomacy;
 usCensus?:EthnicChart;
 ethnicRegions?:EthnicRegion[];
 ethnicContext?:EthnicContext[];
 profile?:CountryProfile;
 photoEdits?:PhotoEdit[];
 subjectId?:string;
 capital?:{lon:number;lat:number};
 baseIsos?:string[];
 baseRings?:number;
 rings:Point[][];
 displayQuality:number;
}
// Older edited films only carry the chosen title in the finished profile.
export function filmOwnerNames(scene:PhotoFilmScene,language:'en'|'zh'='en'){
 const {subjectId,customNames,photoEdits}=scene;
 const subject=scene.subjectLabel??scene.profile;
 if(!subjectId||!subject||!photoEdits?.length)return customNames;
 const name=language==='zh'?subject.name:subject.nativeName;
 return name?{...customNames,[subjectId]:name}:customNames;
}
// DATA-023 removes covered patches and ambiguous nationwide anchors upstream.
// Test anchors against the final selection, including holes and transfers.
export type ContextRecord={kind?:EthnicContext['kind'];color?:string;name:string;anchors?:Point[]};
export function selectContext(context:ContextRecord[],contains:(lon:number,lat:number)=>boolean){
 const labels:EthnicContext[]=[];
 for(const entry of context){
  if(!entry.kind)continue;
  const point=entry.anchors?.find(([lon,lat])=>contains(lon,lat));
  if(point)labels.push({name:settlementName(entry),kind:entry.kind,color:entry.color,lon:point[0],lat:point[1]});
 }
 return labels;
}

// Map swatches repeat across distant regions. Differentiate adjacent slices
// with a darker shade while retaining the source hue. Census colours are fixed.
export function colorEthnicChart(chart:EthnicChart,scene:PhotoFilmScene){
 if(chart.censusScope||chart.basis==='undivided')return chart;
 const regions=scene.ethnicRegions??[],labels=[...regions,...(scene.ethnicContext??[])];
 const used=new Set<string>();
 for(const group of chart.groups){
  const name=group.name==='弗里斯人'?'弗里斯兰人':group.name;
  const match=regions.find(r=>group.regionIds?.includes(r.id))??labels.find(r=>r.name===name);
  delete group.color;
  if(!match?.color||!/^#[0-9a-f]{6}$/i.test(match.color))continue;
  let color=match.color;
  if(used.has(color))color=color.replace(/[0-9a-f]{2}/gi,v=>Math.round(parseInt(v,16)*.66).toString(16).padStart(2,'0'));
  if(!used.has(color)){group.color=color;used.add(color);}
 }
 return chart;
}

const moveSeconds=3.5;
const explainStart=moveSeconds+3.5;
// Fit the reverse sweep into the opening, leaving time for blank before terrain.
const peelFrames=Math.floor((explainStart-moveSeconds)*photoFilm.fps/peelStages.length);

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
 const fit=fitDeclarationOutlines(rings.flat(),{width:width-filmMapLeft-96,height,globe:true},0,true);
 if(!fit)throw Error('当前国土无法完整纳入球面镜头');
 // Move the aim point west on the globe, keeping the subject to the right of the card.
 const globe=new GlobeCamera();
 globe.pitch=0;
 globe.syncFromMercator(fit);
 const center=globe.unproject((width-filmMapLeft)/2+24,height/2,globe.frame(width,height));
 if(!center.hit)throw Error('球面镜头无法对准该国');
 return {x:center.x,y:center.y,scale:fit.scale};
}
type Cue={start:number;stage:Stage;duration:number;mode:'opening'|'peel'|'explain'|'restore';points?:FilmMarker[]};
// One event includes the reveal, camera travel and reading time.
export const markerSeconds=4;
export const diplomaticBearing=5;
const mapFade=.5,widenSeconds=2.5,regionalHold=.5;
const markerLead=.25,travelSeconds=2.5,returnSeconds=2.5,fadeSeconds=.25;
// Use a linear measure of the final territory, not the extent of nearby
// countries or outlying islands. Older drafts may have only an overview.
export function markerZoom(areaKm2:number|undefined,overview:Camera){
 const spanKm=areaKm2!==undefined&&Number.isFinite(areaKm2)&&areaKm2>0
  ?Math.sqrt(areaKm2)
  :overview.scale*photoFilm.height*Math.cos(mercatorToLonLat(overview.x,overview.y).lat)/1000*.65;
 return 1.5+3.5*Math.min(1,spanKm/1000);
}
export function filmTimeline(markers:FilmMarkers){
 const cues:Cue[]=[
  {start:0,stage:'complete',duration:0,mode:'opening'},
  ...peelStages.map((stage,i)=>({start:(moveSeconds*photoFilm.fps+peelFrames*i)/photoFilm.fps,stage,duration:stage==='blank'?.28:.3,mode:'peel' as const})),
 ];
 let start=explainStart;
 for(const stage of chapters){
  const points=markers[stage];
  if(!points||points.length<2)throw Error(layerNames[stage]+'至少需要两个标注');
  const duration=stage==='diplomacy'?mapFade+widenSeconds+regionalHold:1;
  cues.push({start,stage,duration,mode:'explain',points});
  start+=duration+points.length*markerSeconds+returnSeconds;
 }
 const restore=widenSeconds+mapFade;
 cues.push({start,stage:'complete',duration:restore,mode:'restore'});
 return {cues,restoreStart:start,duration:start+restore+moveSeconds};
}
type Timeline=ReturnType<typeof filmTimeline>;
function focusAt(points:FilmMarker[],time:number,layer:Chapter){
 const index=Math.floor(time/markerSeconds);
 if(index>=points.length)return;
 const phase=time-index*markerSeconds,remaining=markerSeconds-phase;
 // Fade out inside this event so the next point owns its entire interval.
 const opacity=ease(phase/.2)*ease(remaining/fadeSeconds);
 const hold=phase>=travelSeconds&&remaining>fadeSeconds;
 return {layer,hold,index,point:points[index],count:points.length,opacity};
}
// A small island may need a much wider frame to show the opposite shore.
export function diplomaticCamera(scene:PhotoFilmScene,base:Camera){
 const anchors=scene.diplomacyMap?.neighbors.map(n=>{
  const {x,y}=lonLatToMercator(n.lon*DEG,n.lat*DEG);return [x,y] as Point;
 });
 if(!anchors?.length)return {...base,scale:base.scale*1.24};
 try{
  const fit=filmCamera([...scene.rings,anchors]);
  return {...fit,scale:Math.max(fit.scale,base.scale)*1.24};
 }catch{return base;}
}
// Target the middle of the unobstructed map, regardless of adjacent events.
// Solve on the sphere so the diplomatic bearing and high latitudes use the same anchor.
function eventCamera(point:Point,base:Camera,bearing:number,zoom:number){
 const {width,height}=photoFilm;
 const camera={x:point[0],y:point[1],scale:Math.max(.05,base.scale/zoom)};
 const globe=new GlobeCamera();
 globe.pitch=0;globe.bearing=bearing*DEG;
 for(let i=0;i<4;i++){
  globe.syncFromMercator(camera);
  const aim=globe.unproject((width+filmMapLeft)/2,height*.55,globe.frame(width,height));
  if(!aim.hit)break;
  camera.x+=wrapLon((point[0]-aim.x)/EARTH_R)*EARTH_R;
  camera.y+=point[1]-aim.y;
 }
 return camera;
}
export function checkMarkerView(rings:Point[][],points:FilmMarker[],camera=filmCamera(rings),bearing=0,areaKm2?:number){
 const zoom=markerZoom(areaKm2,bearing?filmCamera(rings):camera);
 const globe=new GlobeCamera();
 globe.pitch=0;globe.bearing=bearing*DEG;
 const {width,height}=photoFilm;
 for(const point of points){
  const {x,y}=lonLatToMercator(point.lon*DEG,point.lat*DEG);
  globe.syncFromMercator(eventCamera([x,y],camera,bearing,zoom));
  const p=globe.projectMercator(x,y,globe.frame(width,height));
  if(!(p.visible&&p.x>filmMapLeft&&p.x<width&&p.y>0&&p.y<height))throw Error(point.name+' 无法取景，请核对标注经纬度');
 }
}
function ease(t:number){
 t=Math.min(1,Math.max(0,t));
 return t*t*t*(10+t*(6*t-15));
}

// Ramp velocity at either end of a pan and cruise through the middle.
// Integrating the cosine ramp gives zero acceleration at both joins.
function panProgress(t:number){
 const ramp=.25;
 if(t>1-ramp)return 1-panProgress(1-t);
 if(t>=ramp)return (t-ramp/2)/(1-ramp);
 return (t-ramp*Math.sin(Math.PI*t/ramp)/Math.PI)/(2*(1-ramp));
}
function fly(from:Camera,to:Camera,t:number,pullback=0){
 if(t<=0)return from;
 if(t>=1)return to;
 const u=panProgress(t);
 // Keep the pan path independent of the small, symmetric change in zoom.
 // Scale is metres per pixel, so a 6% drop in magnification divides by .94.
 const scale=from.scale+(to.scale-from.scale)*u;
 const k=from.scale===to.scale?u:u*(from.scale+scale)/(from.scale+to.scale);
 const zoom=1-pullback*Math.sin(Math.PI*t)**2;
 return {x:from.x+(to.x-from.x)*k,y:from.y+(to.y-from.y)*k,scale:scale/zoom};
}
function trackLayer(base:Camera,points:FilmMarker[],start:number,end:number,frames:Camera[],bearing:number,zoom:number){
 const {fps}=photoFilm;
 const stops=points.map((point,i)=>({
  ...lonLatToMercator(point.lon*DEG,point.lat*DEG),time:start+i*markerSeconds,
 }));
 const delta=(a:number,b:number)=>wrapLon((b-a)/EARTH_R)*EARTH_R;
 // Unwrap once, including across consecutive stops on opposite sides of the date line.
 for(let i=0;i<stops.length;i++){
  const x=stops[i-1]?.x??base.x;
  stops[i].x=x+delta(x,stops[i].x);
 }
 const aims=stops.map(p=>eventCamera([p.x,p.y],base,bearing,zoom));
 const pullback=start+points.length*markerSeconds-fadeSeconds;
 for(let i=0;i<stops.length;i++){
  const from=aims[i-1]??base,to=aims[i],begin=stops[i].time;
  const distance=Math.hypot(to.x-from.x,to.y-from.y);
  const reduction=i===0?0:.06*Math.min(1,distance/(1.5*photoFilm.height*from.scale));
  const until=stops[i+1]?.time??pullback;
  for(let frame=Math.round(begin*fps);frame<until*fps;frame++){
   frames[frame]=fly(from,to,(frame/fps-begin-markerLead)/(travelSeconds-markerLead),reduction);
  }
 }
 const last=aims[aims.length-1];
 const target={...base,x:last.x+delta(last.x,base.x)};
 for(let frame=Math.round(pullback*fps);frame<(end-.25)*fps;frame++){
  frames[frame]=fly(last,target,(frame/fps-pullback)/(end-.25-pullback));
 }
}

export function filmTrack(base:Camera,timeline:Timeline,regional=base,areaKm2?:number){
 const zoom=markerZoom(areaKm2,base);
 const {fps}=photoFilm;
 const frames:Camera[]=Array(timeline.restoreStart*fps).fill(base);
 const diplomacy=timeline.cues.find(c=>c.stage==='diplomacy'&&c.mode==='explain')!;
 // Keep the country over the same part of the screen while the globe turns.
 // Scale and projected translation advance together, taking the short arc.
 const arc=(phase:number)=>{
  const u=ease(phase);
  if(u<=0)return {camera:base,pitch:0,bearing:0};
  if(u>=1)return {camera:regional,pitch:0,bearing:diplomaticBearing};
  const scale=base.scale*(regional.scale/base.scale)**u;
  const k=regional.scale===base.scale?u:(scale-base.scale)/(regional.scale-base.scale);
  const camera={scale,x:base.x+wrapLon((regional.x-base.x)/EARTH_R)*EARTH_R*k,y:base.y+(regional.y-base.y)*k};
  return {camera,pitch:0,bearing:diplomaticBearing*u};
 };
 // Each chapter begins at rest at its own overview.
 for(const [i,cue] of timeline.cues.entries()){
  if(!cue.points)continue;
  const start=cue.start+cue.duration,end=timeline.cues[i+1].start;
  const overview=cue.stage==='diplomacy'?regional:base;
  if(overview!==base)frames.fill(overview,Math.round(start*fps),Math.round(end*fps));
  trackLayer(overview,cue.points,start,end,frames,overview===base?0:diplomaticBearing,zoom);
 }
 return (time:number)=>{
  const edge=Math.min(time,timeline.duration-time);
  if(regional!==base&&time>=diplomacy.start&&edge>=moveSeconds){
   if(time>=timeline.restoreStart)return arc(1-(time-timeline.restoreStart)/widenSeconds);
   if(time<diplomacy.start+diplomacy.duration)return arc((time-diplomacy.start-mapFade)/widenSeconds);
   return {camera:frames[Math.round(time*fps)]??regional,pitch:0,bearing:diplomaticBearing};
  }
  if(edge>=moveSeconds)return {camera:frames[Math.round(time*fps)]??base,pitch:0,bearing:0};
  // The opening and closing shots follow the same shallow arc.
  const u=ease(1-edge/moveSeconds);
  if(!u)return {camera:base,pitch:0,bearing:0};
  const camera={
   x:base.x+base.scale*photoFilm.width*.027*u,
   y:base.y-base.scale*photoFilm.height*(.028*u+.048*u*(1-u)),
   scale:base.scale*1.055**u,
  };
  return {camera,pitch:10*u,bearing:-6*u};
 };
}

export function filmFrame(time:number,timeline:Timeline){
 const {cues,restoreStart,duration:total}=timeline;
 const t=Math.max(0,Math.min(time,total));
 let i=0;
 while(i+1<cues.length&&t>=cues[i+1].start)i++;
 const {start,stage,duration,mode,points}=cues[i];
 const previous=cues[Math.max(0,i-1)].stage;
 const elapsed=t-start;
 // Switch layers only at identical poses, before pulling out and after returning.
 const blend=mode==='restore'?ease((elapsed-widenSeconds)/mapFade):
  mode==='explain'&&stage==='diplomacy'?ease(elapsed/mapFade):duration?ease(elapsed/duration):1;
 const edge=Math.min(t,total-t);
 // Keep one lower frame on screen. Only its contents turn over between cues.
 const card=ease((t-moveSeconds+1.3)/1.2)*ease((total-moveSeconds-t)/1.2);
 const noteOpacity=ease((t-moveSeconds)/.38)*ease((restoreStart+.8-t)/.8);
 const resize=mode==='explain'?ease((elapsed-.1)/.72):1;
 const roll=mode==='peel'&&previous!=='complete'?ease(elapsed/.24):1;
 const previousOpacity=mode==='explain'?ease(1-elapsed/.42):
  mode==='restore'?1:1-roll;
 // Let the small title frame open far enough for full lines before fading them in.
 const textStart=previous==='blank' ? .64 : .48;
 const textOpacity=mode==='explain'?ease((elapsed-textStart)/(1-textStart)):mode==='peel'?roll:0;
 const focus=points&&elapsed>=duration?focusAt(points,elapsed-duration,stage as Chapter):undefined;
 // Restore also spans the final orbit. Once the fade ends the orbit uses the political map.
 const diplomaticShot=mode==='explain'&&stage==='diplomacy'||mode==='restore'&&blend<1;
 return {focus,stage,previous,blend,mode,diplomaticShot,card,noteOpacity,resize,previousOpacity,textOpacity,
  // Finish extending the top bar before the country card becomes visible.
  hudTime:2.45*Math.min(edge/(moveSeconds-1.3),1)};
}
