import type {Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,mercatorToLonLat} from '../../b-code-共享组件/media/src/globe-math.js';
import type {HistoricalTimeline,HistoricalEvent} from '../contracts/project.js';
import type {HistoryFootprint as Extent} from '../contracts/journey.js';
import type {Entry} from './history-entries.js';

type Province={code:string;start:string;label:[number,number,number,string,string]};
export type ChangeSources={
 polity:{origin:Point;spans:{id?:string;until:string}[]};
 parcels:{events:HistoricalEvent[]};provinces:{records:Province[]};states:Record<string,string>;
};

export async function readUsLand(read:(name:string)=>Promise<any>):Promise<ChangeSources>{
 const [polity,parcels,provinces,states]=await Promise.all(
  ['polity-subdivision','westward-parcels','province-history','history-state-changes'].map(read));
 return {polity,parcels,provinces,states};
}

function lonLat(x:number,y:number):Point{
 const p=mercatorToLonLat(x,y);return [p.lon/DEG,p.lat/DEG];
}
// Pick an interior point of the largest changed triangle. A centroid of
// multiple disconnected islands may land in the sea or another country.
function anchor(mesh:string,[x,y]:Point):Point{
 const bytes=Buffer.from(mesh,'base64');
 let best=-1,point:Point|undefined;
 for(let i=0;i<bytes.length;i+=24){
  const a=bytes.readFloatLE(i),b=bytes.readFloatLE(i+4),c=bytes.readFloatLE(i+8),d=bytes.readFloatLE(i+12);
  const e=bytes.readFloatLE(i+16),f=bytes.readFloatLE(i+20);
  const size=Math.abs((c-a)*(f-b)-(d-b)*(e-a));
  if(size>best){best=size;point=lonLat(x+(a+c+e)/3,y+(b+d+f)/3);}
 }
 if(!point)throw Error('领土变化缺少三角网');
 return point;
}

export function usLandEntries(t:HistoricalTimeline,periods:Extent[],data:ChangeSources){
 const d=t.direction!,events=t.events??[],entries:Entry[]=[];
 const inRange=(date:string)=>date>=t.startDate&&date<=t.endDate;
 const inside=([x,y]:Point)=>d.windows.some(([w,s,e,n])=>x>=w&&x<=e&&y>=s&&y<=n);
 const {polity,parcels,provinces,states}=data;
 const byId=new Map(events.map(e=>[e.id,e]));
 // Resolve copy independently of the representative map point. For example,
 // an agreement signed abroad still points at the affected territory.
 function copy(id:string,date:string){
  const e=byId.get(id);
  if(!e||e.series!==d.series||e.date!==date||!e.description)
   throw Error('西进事件场缺少对应记录或日期不符 '+id+' '+date);
  return {heading:e.title,detail:e.description,source:e.source};
 }
 const changed=(p:Extent)=>anchor(p.mesh||p.lossMesh,polity.origin);
 for(const e of events){
  // Synthetic records are joined below by tract, province or extent.
  if(!inRange(e.date)||e.series!==d.series||/^(westward-land-|state-|boundary-|extent-)/.test(e.id))continue;
  const marker=d.markers?.[e.id],abroad=marker?.extentOf;
  let coordinates=marker?.anchor??e.coordinates;
  if(!abroad&&!inside(coordinates))continue;
  if(abroad){
   const day=byId.get(abroad)?.date;
   const p=periods.find(p=>p.start===day&&p.mesh);
   if(p)coordinates=changed(p);
   else continue;
  }
  entries.push({id:e.id,date:e.date,...copy(e.id,e.date),category:'领土交接',coordinates,records:[]});
 }

 // Join by tract ID AND effective date. A shared day alone is insufficient
 // (e.g. the Walla Walla and Yakama instruments of 1855-06-09).
 const transfers=new Map(polity.spans.filter(s=>s.id).map(s=>['westward-land-'+s.id!.toLowerCase(),s.until]));
 const deeds=new Map<string,Entry>();
 for(const e of parcels.events){
  if(transfers.get(e.id)!==e.date||!inRange(e.date)||!inside(e.coordinates))continue;
  const key=e.date+' '+e.source;
  let row=deeds.get(key)??entries.find(r=>r.date===e.date&&(r.source===e.source||d.markers?.[r.id]?.mergeParcels));
  if(!row){
   row={id:e.id,date:e.date,...copy(e.id,e.date),
    category:'谈判实控',coordinates:e.coordinates,records:[]};
   entries.push(row);
  }
  row.category=e.description?.includes('仅作年代定位')?'地图分期':'谈判实控';
  row.records.push(e.id);deeds.set(key,row);
 }
 const first=new Set<string>(),adjustments=new Map<string,Province[]>();
 for(const p of [...provinces.records].sort((a,b)=>a.start.localeCompare(b.start))){
  const original=!first.has(p.code);
  if(original)first.add(p.code);
  const date=p.start,coordinates=lonLat(p.label[0],p.label[1]);
  if(!inRange(date)||!inside(coordinates))continue;
  if(!original){
   if(!adjustments.has(date))adjustments.set(date,[]);
   adjustments.get(date)!.push(p);continue;
  }
  const existing=entries.find(e=>e.date===date&&d.markers?.[e.id]?.admission);
  const founding=date<'1791';
  const row=existing??{date,id:'state-'+p.code,coordinates,records:[] as string[],
   ...copy('state-'+p.code,date),category:founding?'最初十三州':'建州领土'};
  row.records.push('state:'+p.code);
  if(!existing)entries.push(row);
 }
 for(const [date,list] of adjustments){
  const admission=entries.find(e=>e.date===date&&e.records.some(k=>k.startsWith('state:')));
  const p=list[0],mesh=states[date];
  const row=admission??{date,id:'boundary-'+date,category:'州界调整',records:[] as string[],
   ...copy('boundary-'+date,date),
   coordinates:mesh?anchor(mesh,polity.origin):lonLat(p.label[0],p.label[1])};
  row.records.push(...list.map(s=>'boundary:'+s.code+':'+date));
  if(!admission)entries.push(row);
 }
 for(const p of periods){
  const date=p.start;
  if(!inRange(date)||!(p.mesh||p.lossMesh))continue;
  const record='extent:'+date;
  const match=entries.find(e=>e.date===date&&byId.get(e.id)?.kind!=='seat'&&
   (!e.id.startsWith('westward-land-')||d.markers?.[e.id]?.mergeExtent));
  if(match){match.records.push(record);continue;}
  const coordinates=changed(p);
  if(!inside(coordinates))continue;
  const id='extent-'+date;
  entries.push({id,date,...copy(id,date),category:byId.get(id)?.kind==='secession'?'南北战争':'地图分期',
   records:[record],coordinates});
 }
 for(const row of entries)row.major=row.records.some(r=>r.startsWith('extent:'));
 return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
