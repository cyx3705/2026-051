import type {Point} from '../src/engine-types.js';
import {DEG,mercatorToLonLat} from '../src/globe-math.js';
import type {HistoricalTimeline,HistoricalEvent} from '../contracts/project.js';
import {secessions,type HistoryEntry,type HistoryFootprint as Extent} from '../contracts/journey.js';

export type {Extent};
type Province={code:string;start:string;label:[number,number,number,string,string]};
export type ChangeSources={
 polity:{origin:Point;spans:{id?:string;until:string}[]};
 parcels:{events:HistoricalEvent[]};provinces:{records:Province[]};states:Record<string,string>;
};
type Entry=HistoryEntry&{id:string;date:string;heading:string;category:string};
const paris='paris-treaty-us-britain',independence='declaration-of-independence';
const seatPrefix='westward-seat-';
const affected:Record<string,string>={
 [paris]:paris,'westward-guadalupe-hidalgo':'westward-mexican-cession','westward-gadsden-signing':'westward-gadsden',
};
const labels:Record<string,string>={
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
const names:Record<string,string>={
 '1824-05-26':'国会划定阿肯色领地西界',
 '1777-01-15':'佛蒙特宣布独立','1863-08-05':'西弗吉尼亚州接纳伯克利县','1863-11-02':'西弗吉尼亚州接纳杰斐逊县',
 '1865-06-02':'内战末期的南部疆界变化',
};
const sources:Record<string,string>={
 '1777-01-15':'https://outside.vermont.gov/dept/sos/VSARA/Publications/2023_Vermont_LegislativeDirectory_StateManual.pdf#page=14',
 '1824-05-26':'https://www.govinfo.gov/content/pkg/STATUTE-4/pdf/STATUTE-4.pdf#page=90',
 '1863-08-05':'https://tile.loc.gov/storage-services/service/rbc/rbpe/rbpe18/rbpe189/18900500/18900500.pdf#page=5',
 '1863-11-02':'https://tile.loc.gov/storage-services/service/rbc/rbpe/rbpe18/rbpe189/18900500/18900500.pdf#page=5',
};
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

export function historyEntries(t:HistoricalTimeline,periods:Extent[],data:ChangeSources){
 const d=t.direction!,events=t.events??[],entries:Entry[]=[];
 const inRange=(date:string)=>date>=t.startDate&&date<=t.endDate;
 const inside=([x,y]:Point)=>d.windows.some(([w,s,e,n])=>x>=w&&x<=e&&y>=s&&y<=n);
 const {polity,parcels,provinces,states}=data;
 const changed=(p:Extent)=>anchor(p.mesh||p.lossMesh,polity.origin);
 for(const e of events){
  if(!inRange(e.date))continue;
  const abroad=d.home==='USA'&&affected[e.id];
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
  entries.push({id:e.id,date:e.date,heading:e.title,category,coordinates,source:e.source,detail:e.description,records:[]});
 }
 if(d.home!=='USA')return entries.sort((a,b)=>a.date.localeCompare(b.date));

 // Join by tract ID AND effective date. A shared day alone is insufficient
 // (e.g. the Walla Walla and Yakama instruments of 1855-06-09).
 const transfers=new Map(polity.spans.filter(s=>s.id).map(s=>['westward-land-'+s.id!.toLowerCase(),s.until]));
 const deeds=new Map<string,Entry>();
 for(const e of parcels.events){
  if(transfers.get(e.id)!==e.date||!inRange(e.date)||!inside(e.coordinates))continue;
  const key=e.date+' '+e.source;
  let row=deeds.get(key)??entries.find(r=>r.date===e.date&&(r.source===e.source||r.id==='westward-treaty-fort-stanwix'));
  if(!row){
   const sentences=(e.description??'').split('。').filter(s=>s&&!/^[RS]\d|^涉及|^图示|^按地图|^同日|^地块位于/.test(s));
   const detail=sentences.find(s=>s.includes('仅作年代定位'))??sentences[0];
   const treaty=detail?.match(/^(?:\d{4}年(?:\d+月\d+日)?)?([\u4e00-\u9fa5]{2,7}条约)/)?.[1];
   const heading=treaty??e.title.replace(/^[RS]\d+\w*\s*/i,'');
   row={id:e.id,date:e.date,heading,category:'谈判实控',
    coordinates:e.coordinates,source:e.source,records:[],detail:detail?detail+'。':undefined};
   entries.push(row);
  }
  row.category=row.detail?.includes('仅作年代定位')?'地图分期':'谈判实控';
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
   heading:state+(founding?'批准美国宪法':'加入联邦'),category:founding?'最初十三州':'建州领土'};
  row.records.push('state:'+p.code);
  if(!existing)entries.push(row);
 }
 for(const [date,list] of adjustments){
  const admission=entries.find(e=>e.date===date&&e.records.some(k=>k.startsWith('state:')));
  const p=list[0],mesh=states[date];
  const row=admission??{date,id:'boundary-'+date,category:'州界调整',records:[] as string[],
   heading:names[date]??list.map(p=>p.label[4]).join('、')+'边界调整',source:sources[date],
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
  const heading=state?state+'宣布脱离联邦':names[date]??'美国本土疆界变化';
  entries.push({id:'extent-'+date,date,heading,category:state?'南北战争':names[date]?'领土变动':'地图分期',
   records:[record],coordinates,source:state?'https://www.nps.gov/gett/learn/historyculture/civil-war-timeline.htm':sources[date]});
 }
 return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
