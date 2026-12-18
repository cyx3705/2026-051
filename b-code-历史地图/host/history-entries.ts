import type {Point} from '../../b-code-共享组件/media/src/engine-types.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import type {HistoryEntry,HistoryFootprint as Extent,TerritoryChange} from '../contracts/journey.js';
import {isWestward} from '../contracts/westward.js';
import {westwardEntries,type ChangeSources} from './westward-entries.js';

export type {Extent,ChangeSources};
export type Entry=HistoryEntry&{id:string;date:string;heading:string;category?:string;major?:boolean;focus?:Point[]};

// MODE-HISTORY-065. The timeline controls inclusion. IDs are opaque, and
// a change can locate the affected land independently of a signing place.
export function historyEntries(t:HistoricalTimeline,periods:Extent[],data?:ChangeSources):Entry[]{
 const d=t.direction!;
 if(isWestward(t)){
  if(!data)throw Error('缺少美国西进专题数据');
  return westwardEntries(t,periods,data);
 }
 const entries:Entry[]=[];
 const changes=new Map<string,TerritoryChange[]>();
 for(const c of d.changes??[]){
  if(!changes.has(c.eventId))changes.set(c.eventId,[]);
  changes.get(c.eventId)!.push(c);
 }
 const major=new Set(d.majorEvents);
 for(const e of t.events??[]){
  if(e.date<t.startDate||e.date>t.endDate||d.series&&e.series!==d.series)continue;
  const regions=changes.get(e.id)??[];
  const coordinates=regions.find(r=>r.anchor)?.anchor??e.coordinates;
  const [x,y]=coordinates;
  if(!d.windows.some(([w,s,e,n])=>x>=w&&x<=e&&y>=s&&y<=n))continue;
  entries.push({id:e.id,date:e.date,coordinates,heading:e.title,detail:e.description,source:e.source,
   category:e.groupTitle,major:major.has(e.id)||regions.length>0,
   records:regions.map(r=>'territory:'+r.kind+':'+r.eventId)});
 }
 const ids=new Set(entries.map(e=>e.id));
 for(const id of [...changes.keys(),...major])if(!ids.has(id))throw Error('专题引用的事件未入镜 '+id);
 if(!entries.length)throw Error('专题在日期和取景窗口内没有可编排事件');
 return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
