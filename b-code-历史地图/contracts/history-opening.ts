import type {Camera} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,EARTH_R,lonLatToMercator,wrapLon} from '../../b-code-共享组件/media/src/globe-math.js';
import {fly} from '../../b-code-共享组件/media/contracts/camera-motion.js';
import {westwardCamera,westwardCoverDate} from './westward-cover.js';
import type {HistoricalTimeline} from './project.js';
import {creditsFrames,creditsStage} from './history-credits.js';

export interface HistoryOpening {
 enabled?:boolean;
 cover?:'westward';
 duration?:number;
 subtitle?:string;
 titleSide?:'auto'|'left'|'right';
}

export function parseOpening(value:HistoryOpening|undefined){
 if(value===undefined)return;
 if(!value||typeof value!=='object'||Array.isArray(value)||
   (value.enabled!==undefined&&typeof value.enabled!=='boolean')||
   (value.cover!==undefined&&value.cover!=='westward')||
   (value.duration!==undefined&&(!Number.isFinite(value.duration)||value.duration<2||value.duration>60))||
   (value.subtitle!==undefined&&(typeof value.subtitle!=='string'||!value.subtitle.trim()||value.subtitle.length>36))||
   (value.titleSide!==undefined&&!['auto','left','right'].includes(value.titleSide)))
   throw Error('片头设置无效，请检查开关、时长（2–60 秒）、封面、副标题和片名位置');
 return value;
}

// The project clock, event shots and edits always use body-relative frames.
// Only the player, music and encoder use presentation time.
export function openingFrames(t:HistoricalTimeline){
 return t.opening&&t.opening.enabled!==false?Math.round((t.opening.duration??9)*t.fps):0;
}
export function filmDuration(t:HistoricalTimeline){
 return t.duration+(openingFrames(t)+creditsFrames(t))/t.fps;
}

export function historyExportRange(t:HistoricalTimeline,slice?:{eventId:string;seconds:number}){
 if(!slice)return {startFrame:0,duration:filmDuration(t)};
 const first=t.shots?.find(s=>s.ids.includes(slice.eventId));
 if(!first||!Number.isFinite(slice.seconds)||slice.seconds<=0)throw Error('无效的切片起点或片长');
 const body=Math.max(0,first.start-2*t.fps);
 return {startFrame:openingFrames(t)+body,duration:Math.min(slice.seconds,t.duration-body/t.fps)};
}

function ease(t:number){
 const u=Math.min(1,Math.max(0,t));
 return u*u*(3-2*u);
}

export function filmPosition(t:HistoricalTimeline,time:number){
 const count=openingFrames(t),index=Math.max(0,Math.round(time*t.fps));
 const bodyFrame=index-count;
 if(t.credits&&bodyFrame>=Math.round(t.duration*t.fps)){
  const end=Math.round(t.duration*t.fps);
  return {index,bodyFrame:end-1,bodyTime:(end-1)/t.fps,opening:undefined,
   credits:creditsStage(bodyFrame-end,t.fps)};
 }
 // Keep linear legacy timelines at their original sub-frame time.
 if(bodyFrame>=0)return {index,bodyFrame,bodyTime:count?bodyFrame/t.fps:time,opening:undefined};
 const u=9*index/Math.max(1,count-1);
 const ramp=(a:number,b:number)=>ease((u-a)/(b-a));
 const cover=t.opening?.cover;
 // Only the visible globe carries the plate date. Wait until the political
 // ink has completely dissolved before seeking back to the opening event.
 const presentation=cover==='westward'?{
  light:1,title:1-ramp(3.3,4.95),ornament:1-ramp(3.5,5.4),
  dates:1-ramp(3,4.55),shade:1-ramp(3.6,6.1),
  fields:1-ramp(2.65,4.35)+ramp(5.5,7.5)
 }:{
  light:ramp(0,1.5),title:ramp(1.5,2.8)*(1-ramp(5.5,6.65)),
  ornament:ramp(1.15,2.45)*(1-ramp(5.6,6.85)),
  dates:ramp(2,3)*(1-ramp(5.5,6.5)),shade:1-ramp(5.55,7.35),
  fields:ramp(5.5,7.5)
 };
 const opening={
  ...presentation,u,cover,coverDate:cover&&u<4.8?westwardCoverDate:undefined,
  cities:ramp(6.05,7.65),panel:ramp(7.65,8.95),
  dock:ramp(5.7,7.65),hud:ramp(7.4,8.05)
 };
 return {index,bodyFrame,bodyTime:0,opening};
}
export type OpeningStage=NonNullable<ReturnType<typeof filmPosition>['opening']>;

export function titleSide(t:HistoricalTimeline,first:Camera){
 const side=t.opening?.titleSide;
 if(side&&side!=='auto')return side;
 // Reserve the side facing away from the mainland at the first shot.
 const [west,,east]=t.direction?.windows[0]??t.viewBounds;
 return wrapLon(first.x/EARTH_R-(west+east)*DEG/2)<0?'left':'right';
}

export function openingCamera(t:HistoricalTimeline,first:Camera,stage:OpeningStage,[w,h]=t.resolution){
 if(stage.cover){
  const progress=.34*Math.min(1,stage.u/8.96)+.66*ease((stage.u-2.55)/6.41);
  return fly(westwardCamera(w,h),first,progress);
 }
 const [west,south,east,north]=t.direction?.windows[0]??t.viewBounds;
 const a=lonLatToMercator(west*DEG,south*DEG),b=lonLatToMercator(east*DEG,north*DEG);
 const scale=Math.max((b.x-a.x)/(.68*w),(b.y-a.y)/(.84*h),first.scale*1.18);
 const side=titleSide(t,first)==='right'?1:-1;
 const x=(a.x+b.x)/2+side*scale*w*.24;
 const start={x:first.x+EARTH_R*wrapLon((x-first.x)/EARTH_R),y:(a.y+b.y)/2,scale};
 // A single continuous push with a gentle drift while the title is readable.
 const progress=.14*ease(stage.u/8.96)+.86*ease((stage.u-4.7)/4.26);
 return fly(start,first,progress);
}
