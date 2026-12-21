import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';

import type {Camera,Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {historyAssetPath} from '../../b-code-共享组件/media/host/paths.js';
import {DEG,GlobeCamera,fitDeclarationOutlines,lonLatToMercator} from '../../b-code-共享组件/media/src/globe-math.js';
import {historicalTimelineEvents,type HistoricalTimeline} from '../contracts/project.js';
import {readUsLand} from './us-land.js';
import {eventLetters,eventSwapFraction,eventSwapSeconds,mapCenter,moveCamera,type HistoryShot} from '../contracts/journey.js';
import {sealOffset,sealRadius} from '../../b-code-共享组件/map/index.js';
import {cameraWindows,planEventPins} from '../contracts/history-markers.js';
import {cardWidth,eventPanelLayout,insetLayout} from '../contracts/history-panel.js';
import {readHistoricalEventField} from './events.js';
import {historyEntries,type Entry,type ChangeSources,type Extent} from './history-entries.js';

export const footprintFile=historyAssetPath('history-footprints.json');

// Measure on the globe: the centre of the map is left of the optical axis.
// Reserve more clearance for pins than for an unmarked shoreline.
function fit(points:Point[],[width,height]:Point,minScale=0,tight=false):Camera{
 const projected=points.map(([lon,lat]):Point=>{
  const p=lonLatToMercator(lon*DEG,lat*DEG);
  return [p.x,p.y];
 });
 let camera=fitDeclarationOutlines(projected,{width:width*.68,height:height*.9,globe:true},120000,true);
 if(!camera)throw Error('本土无法完整取景');
 const [spanX,spanY]=!minScale?[.66,.86]:tight?[.54,.68]:[.47,.63];
 const globe=new GlobeCamera();globe.pitch=0;
 for(let i=0;i<12;i++){
  globe.syncFromMercator(camera);
  const frame=globe.frame(width,height);
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const [x,y] of projected){
   const p=globe.projectMercator(x,y,frame);
   if(!p.visible)throw Error('本土超出球面可视区');
   left=Math.min(left,p.x);right=Math.max(right,p.x);
   top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
  }
  const dx=(left+right)/2-width*mapCenter.x,dy=(top+bottom)/2-height*mapCenter.y;
  const ratio=Math.max((right-left)/(width*spanX),(bottom-top)/(height*spanY));
  const scale=Math.max(minScale,camera.scale*ratio);
  if(Math.abs(dx)+Math.abs(dy)<.2&&Math.abs(scale/camera.scale-1)<.001)break;
  const p=globe.unproject(width/2+dx,height/2+dy,frame);
  camera={x:p.x,y:p.y,scale};
 }
 return camera;
}

// MODE-HISTORY-060. The forecast is independent of the three visible slots.
const forecast=3;
function planEvents(shots:HistoryShot[],resolution:Point,events:HistoricalTimeline['events'],fps:number,rows:Entry[]){
 const reads=shots.filter(s=>s.entry),points=reads.map(s=>s.entry!.coordinates);
 const [width,height]=resolution,unit=Math.min(width/1920,height/1080);
 const right=eventPanelLayout(width,height).left;
 // The full sweep of the emblem includes the letter and the outgoing seal.
 const clearance=sealOffset+sealRadius+3;
 const previews=cameraWindows(resolution);
 const globe=new GlobeCamera();globe.pitch=0;
 function bounds(i:number,ahead:number){
  const first=Math.max(0,i-eventLetters.length);
  const group=points.slice(first,i+ahead+1);
  for(const row of rows.slice(Math.max(0,i-1),i+ahead+1))if(row.focus)group.push(...row.focus);
  return group;
 }
 function contains(camera:Camera,group:Point[],padding:number){
  globe.syncFromMercator(camera);
  const frame=globe.frame(width,height);
  return group.every(([lon,lat])=>{
   const p=globe.projectLonLat(lon*DEG,lat*DEG,frame);
   return p.visible&&Math.min(p.x,right-p.x,height-p.y,p.y-(p.x<(560+clearance)*unit?96*unit:0))>=padding*unit;
  });
 }
 function travelFrames(a:Camera,b:Camera){
  const distance=Math.hypot(b.x-a.x,b.y-a.y,800*unit*(b.scale-a.scale));
  const travel=distance*(a.scale===b.scale?1/a.scale:Math.log(b.scale/a.scale)/(b.scale-a.scale))/unit;
  return Math.ceil(fps*travel/390);
 }
 function afterFade(duration:number){
  return duration-Math.min(eventSwapSeconds*fps,duration*.75)*eventSwapFraction;
 }
 let arrived=-Infinity;
 for(let i=1;i<reads.length;i++){
  const s=reads[i],previous=reads[i-1].camera;
  const group=bounds(i,forecast),floor=s.camera.scale/4;
  // At a fast swap the preceding slot is still fading as the move begins.
  if(i>eventLetters.length&&s.start-reads[i-1].start<1.7*fps)group.push(points[i-eventLetters.length-1]);
  const urgent=!contains(previous,bounds(i,2),clearance);
  const settled=s.start-arrived>=8*fps;
  if(!settled&&!urgent){s.camera=previous;continue;}
  const normal=fit(group,resolution,floor);
  const target=previous.scale>=normal.scale*1.30?normal:fit(group,resolution,floor,true);
  const push=previous.scale>=target.scale*1.30&&settled&&
   reads.at(-1)!.end-s.start>=8*fps&&contains(target,group,clearance);
  // The outer buffer lets an isolated near-edge arrival pass without a correction.
  if(!push&&!urgent&&contains(previous,group,162)){
   s.camera=previous;
   continue;
  }
  s.camera=push?target:fit(group,resolution,previous.scale);
  // A short forecast may allow a deep zoom just as the previous letter
  // retires. Limit the approach if even the fastest smooth move clips it.
  if(push&&!urgent&&i>eventLetters.length){
   const retiring=points[i-eventLetters.length-1];
   const available=afterFade(s.start-reads[i-1].start);
   for(let step=1;step<=10;step++){
    const span=travelFrames(previous,s.camera);
    if(span<=available||contains(moveCamera(previous,s.camera,1-available/span),[retiring],clearance))break;
    s.camera=moveCamera(previous,target,1-step/10);
   }
   if(previous.scale<s.camera.scale*1.30){s.camera=previous;continue;}
  }
  const {x,y,scale}=s.camera;
  if(!urgent&&Math.hypot(x-previous.x,y-previous.y,800*unit*(scale-previous.scale))<60*unit*previous.scale){
   s.camera=previous;
   continue;
  }
  arrived=s.start;
 }
 // Skip a small adjustment that would last only one or two readings.
 // Checking two imminent arrivals from each reading stays within the forecast.
 for(let i=1;i<reads.length;){
  const view=reads[i].camera,previous=reads[i-1].camera;
  let end=i+1;
  while(reads[end]?.camera===view)end++;
  if(end-i<forecast&&end<reads.length&&reads[end].start-reads[i].start<8*fps&&
     previous.scale<view.scale*1.5&&
     reads.slice(i,end).every((_,j)=>contains(previous,bounds(i+j,2),clearance))){
   for(let j=i;j<end;j++)reads[j].camera=previous;
  }
  i=end;
 }
 // Reserve the bottom-left inset for the entire hold, without adding a
 // camera key when the image changes. Shift first, then widen if necessary.
 const illustrated=new Set(events?.filter(e=>e.illustration).map(e=>e.id));
 const box=insetLayout(width,height,true,true);
 // Allow for the HUD width and the sweep across the top-right corner.
 const margin=(clearance+sealRadius+10)*unit;
 const insetRight=box.x+cardWidth*box.scale+margin,insetTop=box.y-margin;
 for(let start=1;start<reads.length;){
  const base=reads[start].camera;
  let end=start+1;
  while(reads[end]?.camera===base)end++;
  const marked=new Set<Point>();
  // During the approach the previous reading still owns the inset.
  for(let i=start-1;i<end;i++){
   const active=reads.slice(Math.max(0,i-eventLetters.length+1),i+1);
   if(active.some(s=>s.inset||illustrated.has(s.ids[0]))){
    for(const s of active)marked.add(s.entry!.coordinates);
    // A script photo enters immediately, while the outgoing pin is still fading.
    if(reads[i].inset&&i>=eventLetters.length)marked.add(points[i-eventLetters.length]);
   }
  }
  const previous=reads[start-1].camera.scale;
  const avoidSmallPush=(scale:number)=>scale<previous&&scale*1.30>previous?previous:scale;
  if(marked.size||avoidSmallPush(base.scale)!==base.scale){
   const group=points.slice(Math.max(0,start-eventLetters.length),Math.max(start+forecast+1,end+2));
   const scales=new Set(Array.from({length:16},(_,step)=>avoidSmallPush(base.scale*(1+step*.04))));
   for(const scale of scales){
    const view={...base,scale};
    globe.syncFromMercator(view);
    const frame=globe.frame(width,height);
    let dx=0,dy=0;
    for(const [lon,lat] of marked){
     const p=globe.projectLonLat(lon*DEG,lat*DEG,frame);
     if(p.x>=insetRight||p.y<=insetTop)continue;
     if(insetRight-p.x<p.y-insetTop)dx=Math.max(dx,insetRight-p.x+10*unit);
     else dy=Math.max(dy,p.y-insetTop+10*unit);
    }
    if(scale===base.scale&&!dx&&!dy)break;
    const p=globe.unproject(width/2-dx,height/2+dy,frame);
    const candidate={x:p.x,y:p.y,scale:view.scale};
    if(p.hit&&contains(candidate,group,clearance)){
     for(let j=start;j<end;j++)reads[j].camera=candidate;
     break;
    }
   }
  }
  start=end;
 }
 let last=shots[0].start;
 for(const [i,s] of shots.entries()){
  if(!i)continue;
  const a=shots[i-1].camera,b=s.camera;
  if(a===b){s.moveFrames=0;continue;}
  const minimum=travelFrames(a,b);
  let span=Math.min(s.start-last,Math.max(minimum,Math.round(fps*2.55)));
  // Delay departure until the retiring badge can finish its fade in clear space.
  const outgoing=shots[i-1-eventLetters.length]?.entry;
  if(outgoing&&shots[i-1].entry){
   const remaining=afterFade(s.start-shots[i-1].start);
   while(span>minimum&&span>remaining&&
    !contains(moveCamera(a,b,1-remaining/span),[outgoing.coordinates],clearance))span--;
  }
  s.moveFrames=span;
  last=s.start;
 }
 planEventPins(shots,resolution,events,previews);
}

export function compileHistoryShots(t:HistoricalTimeline,data:ChangeSources|undefined,periods:Extent[]){
 const d=t.direction!;
 if(!periods?.length)throw Error('缺少本土取景数据 '+d.home);
 const rows=historyEntries(t,periods,data);
 const cache=new Map<Extent,Camera>();
 function period(day:string){
  const p=day<periods[0].start?periods[0]:periods.find(p=>p.start<=day&&day<p.until);
  if(!p)throw Error('缺少本土取景分期 '+day);
  return p;
 }
 function home(day:string){
  const p=period(day);
  if(!cache.has(p))cache.set(p,fit(p.outline,t.resolution));
  return cache.get(p)!;
 }
 const shots:HistoryShot[]=[];
 let cursor=0;
 function push(phase:HistoryShot['phase'],date:string,seconds:number,row?:typeof rows[number]){
  const start=cursor;
  cursor+=Math.max(1,Math.round(t.fps*seconds));
  const {id,heading,category,coordinates,detail,source,records}=row??{};
  const camera=home(date);
  const shot:HistoryShot={start,end:cursor,date,camera,phase,ids:id?[id]:[],heading:heading??''};
  if(category)shot.category=category;
  if(id&&d.markers?.[id]?.inset){
   if(!t.topicId)throw Error('目录图片需要专题编号');
   shot.inset={...d.markers[id].inset,topicId:t.topicId};
  }
  if(coordinates&&records)shot.entry={coordinates,records,...(detail?{detail}:{}),...(source?{source}:{})};
  shots.push(shot);
 }
 if(!rows.length||rows[0].date>t.startDate)push('opening',t.startDate,2);
 for(const [i,row] of rows.entries()){
  const next=rows[i+1]?.date??t.endDate;
  const days=(Date.parse(next)-Date.parse(row.date))/86400000;
  // Entries share the reading window. Each arrival buys time even
  // on the same day, but empty years add only a bounded travel interval.
  const seconds=(row.major?d.major:d.read)/2+Math.min(2.5,Math.sqrt(days)/14);
  push('read',row.date,seconds,row);
 }
 push('ending',t.endDate,2);
 // Keep outlying border markers visible until their last slot expires.
 const tail=rows.slice(-eventLetters.length).map(r=>r.coordinates);
 if(tail.some(([x,y])=>x<d.windows[0][0]||x>d.windows[0][2]||y<d.windows[0][1]||y>d.windows[0][3]))
  shots.at(-1)!.camera=fit([...period(t.endDate).outline,...tail],t.resolution,home(t.endDate).scale);
 planEvents(shots,t.resolution,t.events,t.fps,rows);
 t.shots=shots;t.duration=cursor/t.fps;
}

export async function resolveHistory(t:HistoricalTimeline){
 const d=t.direction;
 if(d?.series||!t.events){
  if(d&&!d.series)throw Error('历史专题须指定事件系列或提供项目事件');
  const field=await readHistoricalEventField();
  t.events=historicalTimelineEvents({...t,events:undefined},field.events)
   .filter(e=>!d?.series||e.series===d.series||!!d.records&&!e.series);
 }
 if(!d)return t;
 const read=async(name:string)=>JSON.parse(await readFile(historyAssetPath(name+'.json'),'utf8'));
 const areas=await read('history-footprints').catch(e=>{
  if(d.records||e.code!=='ENOENT')throw e;
  return {};
 });
 const data=d.records?await readUsLand(read):undefined;
 // A window supplies camera bounds only, never a political boundary.
 const periods:Extent[]=areas[d.home]??(d.records?[]:[{
  start:t.startDate,until:'9999-12-31',mesh:'',lossMesh:'',
  outline:d.windows.flatMap(([w,s,e,n]):Point[]=>[[w,s],[w,n],[e,s],[e,n]]),
 }]);
 compileHistoryShots(t,data,periods);
 return t;
}
