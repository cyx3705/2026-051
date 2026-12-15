import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Camera,Point} from '../src/engine-types.js';
import {DATA} from '../src/paths.js';
import {DEG,GlobeCamera,fitDeclarationOutlines,lonLatToMercator} from '../src/globe-math.js';
import {historicalTimelineEvents,westwardPolityId,type HistoricalTimeline} from '../contracts/project.js';
import {readHistoryNotes,readHistorySidebar,type HistoryNotes} from './history-notes.js';
import {eventLetters,mapCenter,type HistoryShot} from '../contracts/journey.js';
import {readHistoricalEventField} from './events.js';
import {historyEntries,type ChangeSources,type Extent} from './history-entries.js';

export const footprintFile=join(DATA,'区域场','history-footprints.json');

// Measure on the globe: the centre of the map is left of the optical axis.
// Reserve more clearance for pins than for an unmarked shoreline.
function fit(points:Point[],[width,height]:Point,minScale=0):Camera{
 const projected=points.map(([lon,lat]):Point=>{
  const p=lonLatToMercator(lon*DEG,lat*DEG);
  return [p.x,p.y];
 });
 let camera=fitDeclarationOutlines(projected,{width:width*.68,height:height*.9,globe:true},120000,true);
 if(!camera)throw Error('本土无法完整取景');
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
  const ratio=Math.max((right-left)/(width*(minScale ? .55 : .66)),(bottom-top)/(height*(minScale ? .68 : .86)));
  const scale=Math.max(minScale,camera.scale*ratio);
  if(Math.abs(dx)+Math.abs(dy)<.2&&Math.abs(scale/camera.scale-1)<.001)break;
  const p=globe.unproject(width/2+dx,height/2+dy,frame);
  camera={x:p.x,y:p.y,scale};
 }
 return camera;
}

// At each join keep both the departing pin and the active ones,
// plus the next two arrivals. Give more distant changes a tapered margin
// so an isolated outlier does not trigger a sudden change of direction.
function groupBounds(points:Point[],i:number){
 const first=i-eventLetters.length,last=i+2;
 const group=points.slice(Math.max(0,first),last+1);
 const xs=group.map(p=>p[0]),ys=group.map(p=>p[1]);
 const lo=[Math.min(...xs),Math.min(...ys)],hi=[Math.max(...xs),Math.max(...ys)];
 // Allow extra room behind us while the departing marker fades.
 for(const [index,weight] of [[first-1,.65],[last+1,.42],[first-2,.14],[last+2,.14]]){
  const p=points[index];
  if(!p)continue;
  const partial=(k:number)=>p[k]*weight+(1-weight)*Math.max(lo[k],Math.min(hi[k],p[k]));
  group.push([partial(0),partial(1)]);
 }
 return group;
}

function planEvents(shots:HistoryShot[],resolution:Point){
 const reads=shots.filter(s=>s.entry),points=reads.map(s=>s.entry!.coordinates);
 const count=eventLetters.length;
 const [width,height]=resolution,unit=Math.min(width/1920,height/1080);
 const globe=new GlobeCamera();globe.pitch=0;
 for(const [i,s] of reads.entries()){
  if(i===0)continue;
  const group=groupBounds(points,i);
  // A pin near the Columbia is well south of the northern claim limit.
  // Keep the coast in frame across the whole move, including the HUD margin.
  if(reads.slice(Math.max(0,i-1),i+1).some(r=>r.ids[0]?.startsWith('westward-oregon-')))
   group.push([-133.2,54+40/60],[-110,42]);
  const camera=fit(group,resolution,s.camera.scale/4);
  const old=reads[i-1].camera;
  const shift=Math.hypot(camera.x-old.x,camera.y-old.y)/old.scale;
  s.camera=shift<unit*35&&Math.abs(camera.scale/old.scale-1)<.045?old:camera;
 }
 // Pick the pointer direction once, taking into account the other markers
 // for the entire time this event owns its slot, including future arrivals.
 const poses=shots.map(s=>{
  globe.syncFromMercator(s.camera);
  return globe.frame(width,height);
 });
 const offset=shots.indexOf(reads[0]);
 for(const [i,s] of reads.entries()){
  const neighbors:Point[]=[];
  for(let j=Math.max(0,i-count+1);j<i+count&&j<reads.length;j++){
   if(j===i)continue;
   for(let k=Math.max(i,j);k<=Math.min(i,j)+count&&k+offset<poses.length;k++){
    const project=([lon,lat]:Point)=>globe.projectLonLat(lon*DEG,lat*DEG,poses[k+offset]);
    const a=project(points[i]),b=project(points[j]);
    const x=(b.x-a.x)/unit,y=(b.y-a.y)/unit;
    if(Math.hypot(x,y)>145)continue;
    neighbors.push([x,y]);
    const pin=reads[j].entry!.pin;
    if(pin)neighbors.push([x+36*Math.sin(pin.angle),y-36*Math.cos(pin.angle)]);
   }
  }
  let best=Infinity,angle=0;
  for(const n of [0,1,-1,2,-2,3,-3,4]){
   const a=n*Math.PI/4,x=36*Math.sin(a),y=-36*Math.cos(a);
   const cost=neighbors.reduce((sum,[u,v])=>sum+Math.max(0,55-Math.hypot(x-u,y-v))**2,Math.abs(n)*12);
   if(cost<best){best=cost;angle=a;}
  }
  s.entry!.pin={slot:i%count,angle};
 }
}

export function compileHistoryShots(t:HistoricalTimeline,data:ChangeSources,periods:Extent[],notes:HistoryNotes={}){
 const d=t.direction!;
 if(!periods?.length)throw Error('缺少本土取景数据 '+d.home);
 const rows=historyEntries(t,periods,data);
 // Film copy stays local to this project. Never apply a note to another
 // effective date or overwrite the shared historical event catalogue.
 for(const row of rows){
  const note=notes[row.id];
  if(note?.date!==row.date)continue;
  row.heading=note.title;
  row.detail=note.detail;
  row.source??=note.sources[0];
 }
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
  if(coordinates&&records)shot.entry={coordinates,records,...(detail?{detail}:{}),...(source?{source}:{})};
  shots.push(shot);
 }
 if(!rows.length||rows[0].date>t.startDate)push('opening',t.startDate,2);
 for(const [i,row] of rows.entries()){
  const next=rows[i+1]?.date??t.endDate;
  const days=(Date.parse(next)-Date.parse(row.date))/86400000;
  // Entries share the reading window. Each arrival buys time even
  // on the same day, but empty years add only a bounded travel interval.
  const major=row.records.some(r=>r.startsWith('extent:'))||row.id==='lexington-concord';
  const seconds=(major?d.major:d.read)/2+Math.min(2.5,Math.sqrt(days)/14);
  push('read',row.date,seconds,row);
 }
 push('ending',t.endDate,2);
 // Keep outlying border markers visible until their last slot expires.
 const tail=rows.slice(-eventLetters.length).map(r=>r.coordinates);
 if(tail.some(([x,y])=>x<d.windows[0][0]||x>d.windows[0][2]||y<d.windows[0][1]||y>d.windows[0][3]))
  shots.at(-1)!.camera=fit([...period(t.endDate).outline,...tail],t.resolution,home(t.endDate).scale);
 planEvents(shots,t.resolution);
 t.shots=shots;t.duration=cursor/t.fps;
}

export async function resolveHistory(t:HistoricalTimeline){
 t.events??=historicalTimelineEvents(t,(await readHistoricalEventField()).events);
 if(t.direction){
  const [areas,polity,parcels,provinces,states]=await Promise.all(['history-footprints','polity-subdivision',
   'westward-parcels','province-history','history-state-changes'].map(async file=>
    JSON.parse(await readFile(join(DATA,'区域场',file+'.json'),'utf8'))));
  const westward=t.direction.home==='USA'&&t.regionCountry===westwardPolityId;
  const notes=westward?await readHistoryNotes():{};
  if(westward)t.sidebar??=await readHistorySidebar();
  compileHistoryShots(t,{polity,parcels,provinces,states},areas[t.direction.home],notes);
 }
 return t;
}
