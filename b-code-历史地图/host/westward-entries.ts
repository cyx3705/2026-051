import type {Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,mercatorToLonLat} from '../../b-code-共享组件/media/src/globe-math.js';
import type {HistoricalTimeline,HistoricalEvent} from '../contracts/project.js';
import {secessions} from '../contracts/westward.js';
import type {HistoryFootprint as Extent} from '../contracts/journey.js';
import type {Entry} from './history-entries.js';

type Province={code:string;start:string;label:[number,number,number,string,string]};
export type ChangeSources={
 polity:{origin:Point;spans:{id?:string;until:string}[]};
 parcels:{events:HistoricalEvent[]};provinces:{records:Province[]};states:Record<string,string>;
};

export async function readWestwardChanges(read:(name:string)=>Promise<any>):Promise<ChangeSources>{
 const [polity,parcels,provinces,states]=await Promise.all(
  ['polity-subdivision','westward-parcels','province-history','history-state-changes'].map(read));
 return {polity,parcels,provinces,states};
}

const paris='paris-treaty-us-britain',independence='declaration-of-independence';
const seatPrefix='westward-seat-';
const affected:Record<string,string>={
 [paris]:paris,'westward-guadalupe-hidalgo':'westward-mexican-cession','westward-gadsden-signing':'westward-gadsden',
};
const labels:Record<string,string>={
 'staten-landing':'独立战争','long-island-withdrawal':'独立战争','manhattan-control':'独立战争',
 'newport-occupation':'独立战争','newport-evacuation':'撤离与接管','dewitts-corner':'原住民土地转移',
 'new-york-evacuation':'撤离与接管','staten-evacuation':'撤离与接管',
 'lexington-concord':'独立战争',[independence]:'宣布独立',[paris]:'领土宣称与划界','louisiana-purchase':'领土取得 · 签约','adams-onis':'条约生效',
 'lower-louisiana':'南部交接','upper-louisiana':'北部交接','east-florida':'东部交接','west-florida':'西部交接',
 'st-croix':'边界勘定','oregon-london':'划界谈判','oregon-renewal':'边界协定',aroostook:'边界争端',
 'oregon-basin':'领土宣称','oregon-polk':'领土宣称','oregon-offer':'划界谈判','oregon-withdrawal':'领土宣称',
 'san-juan-channels':'边界争端','pig-war':'边界争端','san-juan-camps':'共同驻守',
 'washington-arbitration':'仲裁协定','lynn-canal':'临时划界',
 'red-river':'边界协定',maine:'边界协定',texas:'兼并与建州',oregon:'领土划界','mexican-cession':'条约生效',
 'adams-onis-signing':'边界谈判','guadalupe-hidalgo':'和平条约','gadsden-signing':'购地签约',
 'oklahoma-organic-act':'领地组织法','cherokee-outlet':'土地开放公告',gadsden:'购地生效','san-juan':'边界仲裁',vermont:'加入联邦',
};
const datedTerritoryChanges=new Set(['1777-01-15','1824-05-26','1865-06-02']);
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

export function westwardEntries(t:HistoricalTimeline,periods:Extent[],data:ChangeSources){
 const d=t.direction!,events=t.events??[],entries:Entry[]=[];
 const inRange=(date:string)=>date>=t.startDate&&date<=t.endDate;
 const inside=([x,y]:Point)=>d.windows.some(([w,s,e,n])=>x>=w&&x<=e&&y>=s&&y<=n);
 const {polity,parcels,provinces,states}=data;
 const byId=new Map(events.map(e=>[e.id,e]));
 // Resolve copy independently of the representative map point. For example,
 // an agreement signed abroad still points at the affected territory.
 function copy(id:string,date:string,fallback:string){
  const e=byId.get(id);
  if(e?.series!=='us-westward'||e.date!==date||!e.description)
   throw Error('西进事件场缺少对应记录或日期不符 '+id+' '+date);
  return e?.date===date?{heading:e.title,detail:e.description,source:e.source}:{heading:fallback};
 }
 const changed=(p:Extent)=>anchor(p.mesh||p.lossMesh,polity.origin);
 for(const e of events){
  if(!inRange(e.date))continue;
  const abroad=affected[e.id];
  if(!abroad&&(!inside(e.coordinates)||!(e.id===independence||e.id==='lexington-concord'||
    e.id.startsWith('westward-')&&!e.id.startsWith('westward-land-')&&e.id!=='westward-paris-west')))continue;
  const category=e.id.startsWith(seatPrefix)
   ?(e.date<'1781-03-02'?'大陆会议驻地':e.date<'1789-03-04'?'邦联国会驻地':'联邦迁都')
   :labels[e.id.replace(/^westward-/,'')]??'领土交接';
  let coordinates=e.coordinates;
  if(abroad){
   const day=events.find(other=>other.id===abroad)?.date;
   const p=periods.find(p=>p.start===day&&p.mesh);
   if(p)coordinates=changed(p);
   else continue;
  }
  entries.push({id:e.id,date:e.date,...copy(e.id,e.date,e.title),category,coordinates,records:[]});
 }

 // Join by tract ID AND effective date. A shared day alone is insufficient
 // (e.g. the Walla Walla and Yakama instruments of 1855-06-09).
 const transfers=new Map(polity.spans.filter(s=>s.id).map(s=>['westward-land-'+s.id!.toLowerCase(),s.until]));
 const deeds=new Map<string,Entry>();
 for(const e of parcels.events){
  if(transfers.get(e.id)!==e.date||!inRange(e.date)||!inside(e.coordinates))continue;
  const key=e.date+' '+e.source;
  let row=deeds.get(key)??entries.find(r=>r.date===e.date&&(r.source===e.source||r.id==='westward-treaty-fort-stanwix'));
  if(!row){
   row={id:e.id,date:e.date,...copy(e.id,e.date,e.title.replace(/^[RS]\d+\w*\s*/i,'')),
    category:'谈判实控',coordinates:e.coordinates,records:[]};
   entries.push(row);
  }
  row.category=e.description?.includes('仅作年代定位')?'地图分期':'谈判实控';
  row.records.push(e.id);deeds.set(key,row);
 }
 const first=new Map<string,Province>(),adjustments=new Map<string,Province[]>();
 for(const p of [...provinces.records].sort((a,b)=>a.start.localeCompare(b.start))){
  const original=!first.has(p.code);
  if(original)first.set(p.code,p);
  const date=p.start,coordinates=lonLat(p.label[0],p.label[1]);
  if(!inRange(date)||!inside(coordinates))continue;
  if(!original){
   if(!adjustments.has(date))adjustments.set(date,[]);
   adjustments.get(date)!.push(p);continue;
  }
  const existing=entries.find(e=>e.date===date&&['westward-vermont','westward-texas'].includes(e.id));
  const founding=date<'1791',state=p.label[4];
  const row=existing??{date,id:'state-'+p.code,coordinates,records:[] as string[],
   ...copy('state-'+p.code,date,state+(founding?'批准美国宪法':'加入联邦')),category:founding?'最初十三州':'建州领土'};
  row.records.push('state:'+p.code);
  if(!existing)entries.push(row);
 }
 for(const [date,list] of adjustments){
  const admission=entries.find(e=>e.date===date&&e.records.some(k=>k.startsWith('state:')));
  const p=list[0],mesh=states[date];
  const row=admission??{date,id:'boundary-'+date,category:'州界调整',records:[] as string[],
   ...copy('boundary-'+date,date,list.map(p=>p.label[4]).join('、')+'边界调整'),
   coordinates:mesh?anchor(mesh,polity.origin):lonLat(p.label[0],p.label[1])};
  row.records.push(...list.map(s=>'boundary:'+s.code+':'+date));
  if(!admission)entries.push(row);
 }
 for(const p of periods){
  const date=p.start;
  if(!inRange(date)||!(p.mesh||p.lossMesh))continue;
  const record='extent:'+date;
  const match=entries.find(e=>e.date===date&&!e.id.startsWith(seatPrefix)&&(!e.id.startsWith('westward-land-')||date==='1828-05-06'));
  if(match){match.records.push(record);continue;}
  const coordinates=changed(p);
  if(!inside(coordinates))continue;
  const state=first.get(secessions[date])?.label[4];
  const id='extent-'+date;
  entries.push({id,date,...copy(id,date,state?state+'宣布脱离联邦':'美国本土疆界变化'),
   category:state?'南北战争':datedTerritoryChanges.has(date)?'领土变动':'地图分期',records:[record],coordinates});
 }
 for(const row of entries){
  row.major=row.id==='lexington-concord'||row.records.some(r=>r.startsWith('extent:'));
  // The Columbia pins alone miss the northern claim and its coast.
  if(row.id.startsWith('westward-oregon-'))row.focus=[[-133.2,54+40/60],[-110,42]];
 }
 return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
