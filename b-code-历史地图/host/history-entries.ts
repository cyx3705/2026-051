import type {Point} from '../../b-code-共享组件/media/src/engine-types.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import type {HistoryEntry,HistoryFootprint as Extent,TerritoryChange} from '../contracts/journey.js';
import {usLandEntries,type ChangeSources} from './us-land.js';

export type {Extent,ChangeSources};
export type Entry=HistoryEntry&{id:string;date:string;heading:string;category?:string;major?:boolean;focus?:Point[]};

// MODE-HISTORY-065. The timeline controls inclusion. IDs are opaque, and
// a change can locate the affected land independently of a signing place.
export function historyEntries(t:HistoricalTimeline,periods:Extent[],data?:ChangeSources):Entry[]{
 const d=t.direction!;
 const entries:Entry[]=[];
 if(d.records){
  if(!data)throw Error('缺少美国地块与州界数据');
  entries.push(...usLandEntries(t,periods,data));
 }
 const changes=new Map<string,TerritoryChange[]>();
 for(const c of d.changes??[]){
  if(!changes.has(c.eventId))changes.set(c.eventId,[]);
  changes.get(c.eventId)!.push(c);
 }
 const major=new Set(d.majorEvents);
 if(!d.records)for(const e of t.events??[]){
  if(e.date<t.startDate||e.date>t.endDate||d.series&&e.series!==d.series)continue;
  const regions=changes.get(e.id)??[];
  const coordinates=d.markers?.[e.id]?.anchor??regions.find(r=>r.anchor)?.anchor??e.coordinates;
  const [x,y]=coordinates;
  if(!d.windows.some(([w,s,e,n])=>x>=w&&x<=e&&y>=s&&y<=n))continue;
  entries.push({id:e.id,date:e.date,coordinates,heading:e.title,detail:e.description,source:e.source,
   category:e.groupTitle,records:[]});
 }
 const ids=new Set(entries.map(e=>e.id));
 for(const id of [...changes.keys(),...major,...Object.keys(d.markers??{}),...(d.slice?[d.slice.eventId]:[])])
  if(!ids.has(id))throw Error('专题引用的事件未入镜 '+id);
 for(const row of entries){
  const marker=d.markers?.[row.id],regions=changes.get(row.id)??[];
  if(marker?.category)row.category=marker.category;
  if(marker?.focus)row.focus=marker.focus;
  if(marker?.anchor)row.coordinates=marker.anchor;
  row.major ||= major.has(row.id)||regions.length>0;
  row.records.push(...regions.map(r=>'territory:'+r.kind+':'+r.eventId));
 }
 if(!entries.length)throw Error('专题在日期和取景窗口内没有可编排事件');
 return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
