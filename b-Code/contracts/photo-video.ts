import type {Camera,Point} from '../src/engine-types.js';
import type {PhotoEdit} from './country-photo.js';
import {fitDeclarationOutlines} from '../src/globe-math.js';
import {GlobeCamera,DEG,RAD,SOLAR_DECLINATION,mercatorToLonLat,lonLatToMercator,EARTH_R,wrapLon} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export const videoPath='/country-photo/video';
export const photoFilm={width:2560,height:1440,fps:60};

// Each step adds one native layer. The political map trades the economy field for national colours.
export const chapters=['terrain','water','landscape','economy','cities','divisions'] as const;
export const stages=['blank',...chapters,'complete'] as const;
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
export interface FilmCity {name:string;lon:number;lat:number}
export interface FilmMarker extends FilmCity {detail:string}
export type FilmMarkers=Record<Chapter,FilmMarker[]>;
export type TerrainKind='平原'|'丘陵'|'山地'|'高原';
export interface TerrainShare {name:TerrainKind;percent:number}
export type LandscapeKind='水域'|'林地'|'湿生植被'|'农田'|'建设用地'|'裸地'|'冰雪'|'草灌地';
export interface LandscapeShare {name:LandscapeKind;percent:number}
export interface FilmRiver {name:string;km:number;international:boolean;riverId?:string;lon?:number;lat?:number;flowCms?:number}
export interface FilmRiverFlow {name:string;lon:number;lat:number;flowCms:number}
export interface CountryProfile {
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
 profile?:CountryProfile;
 photoEdits?:PhotoEdit[];
 subjectId?:string;
 baseRings?:number;
 rings:Point[][];
 displayQuality:number;
}
const moveSeconds=3.5;
const explainStart=moveSeconds+3.5;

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
type Cue={start:number;stage:Stage;duration:number;mode:'opening'|'peel'|'explain'|'restore';points?:FilmMarker[]};
export const markerSeconds=4;
const previewSeconds=.75,travelSeconds=2.75,returnSeconds=2.5;
const arrival=previewSeconds+travelSeconds,step=markerSeconds+arrival;
export function filmTimeline(markers:FilmMarkers){
 const cues:Cue[]=[
  {start:0,stage:'complete',duration:0,mode:'opening'},
  ...stages.slice(0,-1).reverse().map((stage,i)=>({start:(moveSeconds*photoFilm.fps+27*i)/photoFilm.fps,stage,duration:.36,mode:'peel' as const})),
 ];
 let start=explainStart;
 for(const stage of chapters){
  const points=markers[stage];
  if(!points||points.length<2)throw Error(layerNames[stage]+'至少需要两个标注');
  const duration=1;
  cues.push({start,stage,duration,mode:'explain',points});
  start+=duration+points.length*step+returnSeconds;
 }
 cues.push({start,stage:'complete',duration:1.2,mode:'restore'});
 return {cues,restoreStart:start,duration:start+2+moveSeconds};
}
type Timeline=ReturnType<typeof filmTimeline>;
function focusAt(points:FilmMarker[],time:number,layer:Chapter){
 const i=Math.min(points.length,Math.floor(time/step));
 const phase=time-i*step;
 const returning=i===points.length;
 const hold=!returning&&phase>=arrival;

 // Fade the old label at its own location before introducing the destination.
 const leaving=returning||(i>0&&phase<.25);
 const index=leaving?i-1:i;
 const opacity=leaving?1-ease(phase/(returning ? .65 : .25)):ease((phase-(i ? .25 : 0))/.35);
 return {layer,hold,index,point:points[index],count:points.length,opacity};
}
export function checkMarkerView(rings:Point[][],points:FilmMarker[]){
 const globe=new GlobeCamera();
 globe.pitch=0;globe.syncFromMercator(filmCamera(rings));
 const {width,height}=photoFilm;
 const frame=globe.frame(width,height);
 for(const point of points){
  const p=globe.projectLonLat(point.lon*DEG,point.lat*DEG,frame);
  if(!p.visible||p.x<0||p.x>=width||p.y<0||p.y>=height)throw Error(point.name+' 不在参考图内，请核对标注经纬度');
 }
}
function ease(t:number){
 t=Math.min(1,Math.max(0,t));
 return t*t*t*(10+t*(6*t-15));
}

// Battle's camera follows a filtered target with a critically damped spring.
// Bake the motion at video cadence so seeking or replaying a frame is deterministic.
function trackLayer(base:Camera,points:FilmMarker[],start:number,end:number,frames:Camera[]){
 const {fps,width,height}=photoFilm;
 const stops=points.map((point,i)=>({
  ...lonLatToMercator(point.lon*DEG,point.lat*DEG),time:start+i*step+previewSeconds,
 }));
 const delta=(a:number,b:number)=>wrapLon((b-a)/EARTH_R)*EARTH_R;
 // Unwrap once, including across consecutive stops on opposite sides of the date line.
 for(let i=0;i<stops.length;i++){
  const x=stops[i-1]?.x??base.x;
  stops[i].x=x+delta(x,stops[i].x);
 }
 // Share the framing with adjacent sites. Keep the focus in the open space right of the cards.
 const aims=stops.map((p,i)=>{
  let dx=0,dy=0,span=0;
  for(const other of [stops[i-1],stops[i+1]]){
   if(!other)continue;
   const x=other.x-p.x,y=other.y-p.y;
   const d=Math.hypot(x,y);
   const weight=Math.min(.19,height*base.scale*.072/Math.max(1,d));
   dx+=x*weight;dy+=y*weight;
   span=Math.max(span,d/(base.scale*height));
  }
  // Give more room to widely separated sites; don't zoom in and out for nearby stops.
  const scale=base.scale/(1.68-.32*Math.min(1,span));
  return {x:p.x+dx-width*.1*scale,y:p.y+dy,scale};
 });
 const dt=1/fps,alpha=1-Math.exp(-3.2*dt),omega=2.6,decay=Math.exp(-omega*dt);
 function axis(initial:number){
  let value=initial,target=initial,velocity=0;
  return (desired:number)=>{
   target+=(desired-target)*alpha;
   const error=value-target,v=velocity+omega*error;
   velocity=(velocity-omega*v*dt)*decay;
   value=target+(error+v*dt)*decay;
   return value;
  };
 }
 const followX=axis(base.x),followY=axis(base.y),followZoom=axis(Math.log(base.scale));
 // Finish at the overview a quarter second before the wipe and keep it locked.
 const settled=end-.25;
 let i=0;
 for(let frame=Math.floor(stops[0].time*fps)+1;frame<settled*fps;frame++){
  const time=frame/fps;
  while(i+1<stops.length&&time>=stops[i+1].time)i++;
  const from=aims[i-1]??base,to=aims[i];
  const elapsed=time-stops[i].time;
  const dx=to.x-from.x,dy=to.y-from.y;
  // Let longer pans take more time. Keep the camera settling while the point is being read.
  const distance=Math.hypot(dx,dy)/(height*to.scale);
  const progress=ease(elapsed/(1.6+Math.min(1.25,distance*1.5)));
  const x=followX(from.x+dx*progress),y=followY(from.y+dy*progress);
  const zoom=ease(elapsed/3.6);
  const scale=Math.exp(followZoom(Math.log(from.scale)+Math.log(to.scale/from.scale)*zoom));
  // Couple pan to physical scale during the final pullback to avoid lateral sliding.
  const out=ease(1-(settled-time)/(returnSeconds+1));
  const s=scale*(base.scale/scale)**out;
  const k=out===0?0:(s-scale)/(base.scale-scale);
  frames[frame]={x:x+delta(x,base.x)*k,y:y+(base.y-y)*k,scale:s};
 }
}

export function filmTrack(base:Camera,timeline:Timeline){
 const {fps}=photoFilm;
 const frames:Camera[]=Array(timeline.restoreStart*fps).fill(base);
 // Each chapter begins at rest. Neither its framing nor its spring state depends on other layers.
 for(const [i,cue] of timeline.cues.entries()){
  if(cue.points)trackLayer(base,cue.points,cue.start+cue.duration,timeline.cues[i+1].start,frames);
 }
 return (time:number)=>{
  const edge=Math.min(time,timeline.duration-time);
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
 const blend=duration?ease(elapsed/duration):1;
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
 return {focus,stage,previous,blend,mode,card,noteOpacity,resize,previousOpacity,textOpacity,
  hudTime:2.45*Math.min(edge/moveSeconds,1)};
}
