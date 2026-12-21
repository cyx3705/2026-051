import {isEventKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import type {Bounds,Camera,Point} from '../../b-code-共享组件/media/src/engine-types.js';
import type {HistoricalTimeline,LandView} from './project.js';
import type {EventPin} from '../../b-code-共享组件/map/index.js';
import {EARTH_R,wrapLon,lonLatToMercator,DEG,GlobeCamera} from '../../b-code-共享组件/media/src/globe-math.js';
import {fly} from '../../b-code-共享组件/media/contracts/camera-motion.js';

export type TerritoryChange={
 eventId:string;kind:'gain'|'loss'|'departure'|'boundary'|'control';
 /** Closed geographic rings, in longitude/latitude order. */
 rings:Point[][];anchor?:Point;
};
// MODE-HISTORY-070. Author cues belong to the film, keyed by the event ID.
// The host copies only the resolved inset onto the portable shot.
export type HistoryInset={
 title:string;caption?:string;views?:LandView[];
};
export type EventMarker={
 category?:string;focus?:Point[];anchor?:Point;inset?:HistoryInset;
 extentOf?:string;mergeParcels?:boolean;admission?:boolean;mergeExtent?:boolean;
};
export type Direction={
 records?:'us-land';markers?:Record<string,EventMarker>;slice?:{eventId:string;seconds:number};
 home:string;windows:Bounds[];read:number;major:number;focusKm2?:number;
 series?:string;majorEvents?:string[];changes?:TerritoryChange[];
};
export type HistoryFootprint={start:string;until:string;outline:Point[];mesh:string;lossMesh:string};
export const eventLetters='ABC';
export const eventSwapFraction=.36,eventSwapSeconds=1.2;
export const mapCenter={x:.35,y:.53};
// Keep the film's geographic focus between the editor docks. Correct for
// the latitude-dependent globe scale when shifting the optical axis.
export function previewCamera(camera:Camera,[w,h]:[number,number],width:number,height:number,left:number,right:number){
 const globe=new GlobeCamera();globe.pitch=0;globe.syncFromMercator(camera);
 const focus=globe.unproject(w*mapCenter.x,h*mapCenter.y,globe.frame(w,h));
 const fallback={...camera,scale:camera.scale*Math.max(w/width,h/height)};
 if(!focus.hit||right-left<width*.2)return fallback;
 const unit=Math.min(width/1920,height/1080);
 const span=camera.scale*Math.cos(globe.lat)*Math.max(w*.77/(right-left-64*unit),h*1.05/height);
 let view={x:focus.x,y:focus.y,scale:span/Math.cos(focus.lat)};
 for(let i=0;i<3;i++){
  globe.syncFromMercator(view);
  const frame=globe.frame(width,height);
  const p=globe.projectLonLat(focus.lon,focus.lat,frame);
  const center=globe.unproject(width/2+p.x-(left+right)/2-22*unit,p.y,frame);
  if(!center.hit)return fallback;
  view={x:center.x,y:center.y,scale:span/Math.cos(center.lat)};
 }
 return view;
}
export type HistoryEntry={coordinates:[number,number];detail?:string;source?:string;records:string[];pin?:EventPin};
const phases=['opening','advance','approach','read','group','return','overview','ending'] as const;
export type HistoryShot={
 start:number;end:number;date:string;camera:Camera;phase:typeof phases[number];
 // Frames leading up to this anchor. Zero holds, absent keeps the legacy spline.
 moveFrames?:number;inset?:HistoryInset&{topicId:string};
 ids:string[];heading:string;category?:string;hidePin?:boolean;entry?:HistoryEntry;arrival?:Camera;
};
export type JourneyFrame={shot:HistoryShot;date:string;camera:Camera;elapsed:number;remaining:number;shown:string[];rows:HistoryShot[];outgoing?:HistoryShot};

const name=(s:unknown)=>typeof s==='string'&&s.length>0&&s.trim()===s;
const point=(p:Point)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
function validateInset(i:HistoryInset){
 if(!i||!name(i.title)||i.caption!==undefined&&!name(i.caption)||
  Object.keys(i).some(k=>!['title','caption','views','topicId'].includes(k))||
  i.views!==undefined&&(!Array.isArray(i.views)||!i.views.length||
   !i.views.every(v=>['changes','cessions','homelands','treaties','frontiers','off'].includes(v))))
  throw Error('无效的局部图片标记');
}

export function parseDirection(d?:Direction){
 if(!d)return;
 if(!/^[A-Z]{3}$/.test(d.home)||!Array.isArray(d.windows)||!d.windows.length||
  d.windows.some(b=>!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[0]<-180||b[2]>180||b[1]<-85||b[3]>85||b[0]>=b[2]||b[1]>=b[3])||
  (d.focusKm2!==undefined&&(!Number.isFinite(d.focusKm2)||d.focusKm2<=0))||
  ![d.read,d.major].every(t=>Number.isFinite(t)&&t>=1&&t<=60))throw Error('本土窗口或阅读时长无效');

 if(d.series!==undefined&&!name(d.series))throw Error('历史事件系列无效');
 if(d.majorEvents!==undefined&&(!Array.isArray(d.majorEvents)||!d.majorEvents.every(name)))throw Error('重要事件编号无效');
 if(d.records!==undefined&&(d.records!=='us-land'||d.home!=='USA'||!d.series))throw Error('无效的历史地块数据源');
 if(d.slice!==undefined&&(!name(d.slice?.eventId)||!Number.isSafeInteger(d.slice.seconds)||d.slice.seconds<1))throw Error('无效的默认切片事件');
 if(d.markers!==undefined){
  if(!d.markers||typeof d.markers!=='object'||Array.isArray(d.markers))throw Error('事件标记须以编号为键');
  for(const [id,m] of Object.entries(d.markers)){
   if(!name(id)||!m||typeof m!=='object'||Array.isArray(m)||
    Object.keys(m).some(k=>!['category','focus','anchor','inset','extentOf','admission','mergeExtent','mergeParcels'].includes(k))||
    m.category!==undefined&&!name(m.category)||m.anchor!==undefined&&!point(m.anchor)||
    m.focus!==undefined&&(!Array.isArray(m.focus)||!m.focus.length||!m.focus.every(point))||
    m.extentOf!==undefined&&(!d.records||!name(m.extentOf)||m.anchor!==undefined)||
    [m.mergeExtent,m.mergeParcels,m.admission].some(v=>v!==undefined&&(!d.records||typeof v!=='boolean')))
    throw Error('无效的事件标记 '+id);
   if(m.inset!==undefined)validateInset(m.inset);
  }
 }
 if(d.changes!==undefined){
  if(!Array.isArray(d.changes))throw Error('领土变化须为数组');
  for(const c of d.changes){
   if(!name(c?.eventId)||!['gain','loss','departure','boundary','control'].includes(c.kind)||
      (c.anchor!==undefined&&!point(c.anchor))||!Array.isArray(c.rings)||!c.rings.length)
    throw Error('领土变化缺少事件编号、类型或有效几何');
   for(const ring of c.rings){
    if(!Array.isArray(ring)||ring.length<4||!ring.every(point)||ring.at(-1)![0]!==ring[0][0]||
       ring.at(-1)![1]!==ring[0][1]||new Set(ring.map(p=>p.join(','))).size<3)
     throw Error('领土变化须使用闭合经纬度环 '+c.eventId);
   }
  }
 }
 return d;
}
export function projectedWindows(d:Direction){
 return d.windows.map(([w,s,e,n]):Bounds=>{
  const a=lonLatToMercator(w*DEG,s*DEG),b=lonLatToMercator(e*DEG,n*DEG);
  return [a.x,a.y,b.x,b.y];
 });
}
export function parseShots(shots:HistoryShot[]|undefined,start:string,end:string){
 if(!shots)return;
 let cursor=0,day=start;
 if(!Array.isArray(shots)||!shots.length)throw Error('缺少有效镜头');
 // Older staged projects and running hosts may still supply an A–D rotation.
 // Only migrate a complete, consistent sequence. Preserve its camera and angles.
 const reads=shots.filter(s=>s?.phase==='read');
 if(reads.length>=4&&reads.every((s,i)=>s.entry?.pin?.slot===i%4)){
  let index=0;
  shots=shots.map(s=>s.phase!=='read'?s:{...s,entry:{...s.entry!,
   pin:{...s.entry!.pin!,slot:index++%eventLetters.length}}});
 }
 for(const s of shots){
  if(s.start!==cursor||!Number.isSafeInteger(s.end)||s.end<=cursor||s.date<day||s.date>end||
   !/^\d{4}-\d{2}-\d{2}$/.test(s.date)||!Number.isFinite(Date.parse(s.date))||
   !phases.includes(s.phase)||!Array.isArray(s.ids)||!s.ids.every(id=>typeof id==='string')||typeof s.heading!=='string'||(s.category!==undefined&&typeof s.category!=='string')||
   ![s.camera?.x,s.camera?.y,s.camera?.scale].every(Number.isFinite)||s.camera.scale<=0)throw Error('无效的历史镜头 '+cursor);
  if(s.moveFrames!==undefined&&(!Number.isSafeInteger(s.moveFrames)||s.moveFrames<0||s.moveFrames>s.start))
   throw Error('无效的运镜帧数 '+cursor);
  if(s.arrival!==undefined&&(![s.arrival?.x,s.arrival?.y,s.arrival?.scale].every(Number.isFinite)||s.arrival.scale<=0))
   throw Error('无效的过渡镜头 '+cursor);
  if(s.inset!==undefined)validateInset(s.inset);
  const e=s.entry;
  if(e?.pin!==undefined&&(!Number.isInteger(e.pin?.slot)||e.pin.slot<0||e.pin.slot>=eventLetters.length||
   !Number.isFinite(e.pin.angle)||(e.pin.kind!==undefined&&!isEventKind(e.pin.kind))))throw Error('无效的事件指针 '+cursor);
  if(e!==undefined&&(!Array.isArray(e?.coordinates)||e.coordinates.length!==2||!e.coordinates.every(Number.isFinite)||
    Math.abs(e.coordinates[0])>180||Math.abs(e.coordinates[1])>90||!Array.isArray(e.records)||
    !e.records.every(id=>typeof id==='string')||(e.detail!==undefined&&typeof e.detail!=='string')||
    (e.source!==undefined&&typeof e.source!=='string')))throw Error('无效的历史事件 '+cursor);
  cursor=s.end;day=s.date;
 }
 return shots;
}
// A simultaneous group has several frame anchors on one calendar day.
const dayMs=86400000;
const dayNumber=(date:string)=>Date.parse(date)/dayMs;
type Anchor={frame:number;day:number};
type Clock={fps:number;start:string;end:string;anchors:Anchor[];sidebar:HistoricalTimeline['sidebar'];flagDays:Map<number,number>};
const clocks=new WeakMap<HistoryShot[],Clock>();
function clock(t:HistoricalTimeline){
 const shots=t.shots!,cached=clocks.get(shots);
 if(cached&&cached.fps===t.fps&&cached.start===t.startDate&&cached.end===t.endDate&&cached.sidebar===t.sidebar)return cached;
 const anchors:Anchor[]=[{frame:0,day:dayNumber(t.startDate)}];
 const end={frame:shots.at(-1)!.end-1,day:dayNumber(t.endDate)};
 for(const s of shots){
  if((s.phase==='read'||s.phase==='ending')&&s.start>0&&s.start<end.frame)
   anchors.push({frame:s.start,day:dayNumber(s.date)});
 }
 anchors.push(end);
 // A compressed frame can cross several dates. Pin just the first frame
 // showing a new flag to its effective day, preserving all event anchors.
 const flagDays=new Map<number,number>();
 for(const flag of t.sidebar?.flags??[]){
  if(flag.from<=t.startDate||flag.from>=t.endDate)continue;
  const day=dayNumber(flag.from),[a,b]=segment(anchors,'day',day);
  if(day===b.day)continue;
  const frame=Math.min(b.frame-1,firstFrame(a,b,day));
  if(frame>a.frame&&interpolatedDay(a,b,frame)!==day)flagDays.set(frame,day);
 }
 const result={fps:t.fps,start:t.startDate,end:t.endDate,anchors,sidebar:t.sidebar,flagDays};
 clocks.set(shots,result);
 return result;
}
function segment(anchors:Anchor[],key:keyof Anchor,value:number){
 let lo=0,hi=anchors.length-1;
 while(hi-lo>1){
  const mid=(lo+hi)>>>1;
  // Lower bound for dates makes a seek land on the first simultaneous event.
  if(anchors[mid][key]<value)lo=mid;else hi=mid;
 }
 return [anchors[lo],anchors[hi]];
}
function firstFrame(a:Anchor,b:Anchor,day:number){
 return a.frame+Math.ceil((day-a.day)*(b.frame-a.frame)/(b.day-a.day));
}
function interpolatedDay(a:Anchor,b:Anchor,frame:number){
 return a.day+Math.floor((frame-a.frame)*(b.day-a.day)/Math.max(1,b.frame-a.frame));
}
function dateAtFrame(t:HistoricalTimeline,frame:number){
 const {anchors,flagDays}=clock(t);
 const [a,b]=segment(anchors,'frame',frame);
 const day=flagDays.get(frame)??interpolatedDay(a,b,frame);
 return new Date(day*dayMs).toISOString().slice(0,10);
}
// Ease in log scale so a close approach does not accelerate at the end.
export function moveCamera(from:Camera,to:Camera,t:number):Camera{
 if(t<=0)return from;
 if(t>=1)return to;
 const u=t*t*(3-2*t),log=Math.log(to.scale/from.scale);
 const k=log===0?u:Math.expm1(log*u)/Math.expm1(log);
 return {x:from.x+(to.x-from.x)*k,y:from.y+(to.y-from.y)*k,scale:from.scale*Math.exp(log*u)};
}
// Shape-preserving cubic interpolation. Match the velocity on either
// side of an event and stop only at a reversal or a stationary shot.
function follow(list:HistoryShot[],i:number,frame:number):Camera{
 const a=list[i],b=list[i+1];
 if(!b)return a.camera;
 if(b.moveFrames!==undefined){
  // A long move can start during the preceding reading. Evaluate from absolute
  // frames so slicing and backwards seeks produce the same position.
  let next=i+1;
  while(list[next]?.moveFrames===0)next++;
  const target=list[next];
  if(!target?.moveFrames||frame<=target.start-target.moveFrames)return a.camera;
  return moveCamera(a.camera,target.camera,1-(target.start-frame)/target.moveFrames);
 }
 const length=b.start-a.start,t=(frame-a.start)/length;
 function axis(key:keyof Camera){
  const slope=(p:HistoryShot,q:HistoryShot)=>(q.camera[key]-p.camera[key])/(q.start-p.start);
  const tangent=(p:number,q:number)=>p*q>0?2*p*q/(p+q):0;
  const v=slope(a,b);
  const start=i?tangent(slope(list[i-1],a),v):0;
  const end=list[i+2]?tangent(v,slope(b,list[i+2])):0;
  return a.camera[key]+length*t*(v*t*(3-2*t)+(1-t)*((1-t)*start-t*end));
 }
 return {x:axis('x'),y:axis('y'),scale:axis('scale')};
}
export function journeyAt(t:HistoricalTimeline,time:number):JourneyFrame|undefined{
 const list=t.shots;
 if(!list)return;
 const frame=Math.max(0,Math.min(list.at(-1)!.end-1,Math.round(time*t.fps)));
 let lo=0,hi=list.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(list[mid].end<=frame)lo=mid+1;else hi=mid;}
 const shot=list[lo],prev=list[lo-1]??shot;
 const u=(frame-shot.start)/Math.max(1,shot.end-shot.start-1);
 const date=dateAtFrame(t,frame);
 const elapsed=(frame-shot.start)/t.fps,remaining=(shot.end-frame)/t.fps;
 const recent=list.slice(Math.max(0,lo-eventLetters.length),lo+1).reverse().filter(s=>s.phase==='read');
 const rows=recent.slice(0,eventLetters.length);
 if(shot.entry||shot.phase==='ending'||shot.phase==='opening'){
  const next=list[lo+1]??shot;
  const span=Math.min(1.6*t.fps,(shot.end-shot.start)/(shot.arrival?2:1));
  const camera=shot.entry?.pin||next.entry?.pin?follow(list,lo,frame):shot.arrival&&frame-shot.start<span
   ?fly(shot.arrival,shot.camera,(frame-shot.start)/span)
   :fly(shot.camera,next.arrival??next.camera,1-(shot.end-frame)/span);
  return {date,camera,shot,elapsed,remaining,rows,outgoing:recent[eventLetters.length],shown:rows.flatMap(s=>s.ids)};
 }
 const target=shot.camera,base=prev.camera;
 const dx=wrapLon((target.x-base.x)/EARTH_R)*EARTH_R;
 const moved=Math.abs(dx)+Math.abs(target.y-base.y)+Math.abs(target.scale-base.scale)>.00001;
 const arc=shot.phase==='approach'&&prev.phase==='read'?.06*Math.min(1,Math.hypot(dx,target.y-base.y)/(1.5*t.resolution[1]*base.scale)):0;
 const camera=moved?fly(base,{...target,x:base.x+dx},u,arc):target;
 const shown=shot.phase==='read'&&!shot.hidePin?shot.ids:[];
 return {date,camera,shot,elapsed,remaining,shown,rows};
}
export function journeyTime(t:HistoricalTimeline,day:string){
 if(day<=t.startDate)return 0;
 if(day>t.endDate)return t.duration;
 const {anchors,flagDays}=clock(t);
 const value=dayNumber(day),[a,b]=segment(anchors,'day',value);
 let frame=firstFrame(a,b,value);
 // Keep seeking a lower bound even beside a corrected frame.
 while((flagDays.get(frame-1)??-Infinity)>=value)frame--;
 while((flagDays.get(frame)??Infinity)<value)frame++;
 return frame/t.fps;
}
