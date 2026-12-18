import type {Geometry} from '../viewer/land-geometry.js';
import type {BorderInk} from '../viewer/northern-borders.js';
import {calendarDayMs,type HistoricalEvent,type LandView} from './project.js';

type Entry={date:string;kind:string;until?:string;sources:string[];nation?:string;variant?:string;differentSchedule?:boolean;ioa?:string;note?:string;proposal?:string};
export type Feature={ink?:BorderInk;id:string;name:string;zh:string;source:string;evidence?:string;kind:string;geometry:Geometry;events?:Entry[];start?:string;until?:string};
export type Atlas={version:number;features:Feature[];crosswalk:string};
export type LandChange=Entry&{feature:Feature};
const kinds:Record<string,string>={
 cession:'土地割让',reserve:'保留地记录',unratified:'未获批准',record:'原表条目',treaty:'条约区',
 aggregate:'汇总区',dispute:'争议范围',boundary:'历史界线',homeland:'传统地域',agreement:'协议待批',statute:'法令调整',opening:'开放公告',taking:'强制取得',ratification:'国会批准',
 treaty_site:'条约地点',treaty_extent:'条约关联范围',
};
export const actionName=(kind:string)=>kinds[kind]??kind;
export function landChanges(features:Feature[]):LandChange[]{
 return features.flatMap(feature=>(feature.events??[{
  date:feature.start!,until:feature.until,kind:feature.kind,sources:[feature.source],
 }]).map(event=>({...event,feature}))).sort((a,b)=>a.date.localeCompare(b.date)||a.feature.id.localeCompare(b.feature.id,'en',{numeric:true}));
}
export function matchesView(event:LandChange,mode:LandView){
 if(mode==='off')return false;
 if(mode==='cessions')return event.kind==='cession'||event.kind==='taking'||event.kind==='ratification';
 if(mode==='homelands')return event.kind==='homeland';
 if(mode==='frontiers')return event.kind==='dispute'||event.kind==='boundary';
 if(mode==='treaties')return event.kind==='treaty'||event.kind==='treaty_site'||event.kind==='aggregate';
 return !event.feature.ink?.endsWith('Offer')&&event.kind!=='homeland'&&event.kind!=='aggregate';
}

export function visibleChanges(rows:LandChange[],date:string,mode:LandView){
 const latest=new Map<Feature,LandChange>();
 const recent=new Date(Date.parse(date)-365*calendarDayMs).toISOString().slice(0,10);
 for(const event of rows){
  if(event.date>date)break;
  if(!matchesView(event,mode)||event.until&&date>=event.until)continue;
  // A schedule mention need not transfer land. Neither a proposal nor an
  // unclassified entry should paint over an earlier confirmed transaction.
  if((event.kind==='record'||event.kind==='unratified')&&event.date!==date)continue;
  latest.set(event.feature,event);
 }
 return [...latest.values()].sort((a,b)=>Number(a.date>=recent)-Number(b.date>=recent));
}

export function parcelEvent(row:LandChange,events:ReadonlyMap<string,HistoricalEvent>){
 if(row.feature.kind!=='us'||(row.kind!=='cession'&&row.kind!=='taking'))return;
 return events.get('westward-land-'+row.feature.id.toLowerCase());
}


export function landTitle(row:LandChange,event?:HistoricalEvent){
  if(event)return event.date+' · '+event.title;
  return row.kind==='homeland'?row.feature.zh:
   [row.date,actionName(row.kind),row.feature.kind==='us'?row.feature.id:'',row.feature.zh].filter(Boolean).join(' · ');
}

export function inspectLand(rows:LandChange[],captions:ReadonlyMap<string,HistoricalEvent>,
 project:{startDate:string;endDate:string},mode:LandView,search:string){
 const eventFor=(row:LandChange)=>parcelEvent(row,captions);
 const title=(row:LandChange)=>landTitle(row,eventFor(row));
  const query=search.toLowerCase().trim();
  const exactId=/^[rs]\d+[a-z]?$/.test(query);
  const items=rows.filter(r=>matchesView(r,mode)&&project&&
   r.date<=project.endDate&&(!r.until||r.until>project.startDate)&&
   (!query||(exactId?r.feature.id.toLowerCase()===query:
    [title(r),r.feature.name,r.nation,r.feature.id,eventFor(r)?.description].join(' ').toLowerCase().includes(query))));
  const day=(r:LandChange)=>eventFor(r)?.date??r.date;
  items.sort((a,b)=>day(a).localeCompare(day(b)));
  return {items,exactId};
}
