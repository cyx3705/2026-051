import type {MapEventItem} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-map.js';
import {isEventKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import {planEventPins} from './history-markers.js';
import {parseOpening,type HistoryOpening} from './history-opening.js';
import {parseCredits,type HistoryCredits} from './history-credits.js';
import {parseDirection,parseShots,journeyAt,type Direction,type HistoryShot} from './journey.js';
import type {VideoProject} from '../../b-code-共享组件/media/src/engine-types.js';
import {usesUsLand} from './westward.js';
import {westwardTerrainId} from './westward-terrain.js';
import {validateSidebar,type HistorySidebar} from './history-sidebar.js';

export const historicalModeId='historical-map';
export const westwardProjectEndpoint='/westward-project';
export const historicalEventsEndpoint='/historical-events';
export const historicalEventsPath='事件场/historical-events.json';
export {westwardPolityId} from './westward.js';
export const historyProjectsEndpoint='/history-projects';
export type HistoryProjectInfo={id:string;country:string;home:string;title:string};
export const validPhotoId=(s:string)=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(s);
export const validTopicId=(id:unknown):id is string=>typeof id==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
export const calendarDayMs=86_400_000;
export const landViews=['changes','cessions','homelands','treaties','frontiers','off'] as const;
export type LandView=typeof landViews[number];
const worldEdge=20_037_508.35;

type BoundaryPoint=[number,number];
export interface HistoricalTerritory {id:string;rings:BoundaryPoint[][]}
export interface HistoricalBoundaryPeriod {from:string;until:string;territories:HistoricalTerritory[]}
export interface HistoricalEvent extends MapEventItem {
 source:string;
}

export interface HistoricalTimeline {
 topicId?:string;
 opening?:HistoryOpening;
 credits?:HistoryCredits;
 sidebar?:HistorySidebar;
 direction?:Direction;
 shots?:HistoryShot[];
 title:string;
 startDate:string;
 endDate:string;
 duration:number;
 fps:number;
 resolution:[number,number];
 viewBounds:[number,number,number,number];
 boundaries?:HistoricalBoundaryPeriod[];
 events?:HistoricalEvent[];
 regionCountry?:string;
 landView?:LandView;
 terrainPrediction?:typeof westwardTerrainId;
}

export const calendarYear=(date:string)=>Number(date.slice(0,4));
export const calendarYearStart=(year:number)=>String(year).padStart(4,'0')+'-01-01';

export function calendarMonth(date:string){
 return Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
}

export function calendarMonthStart(month:number){
 return `${String(Math.floor(month/12)).padStart(4,'0')}-${String(month%12+1).padStart(2,'0')}-01`;
}

export function historicalSnapshotDate(date:string,changes:readonly string[]){
 const start=date.slice(0,4)+'-01-01';
 for(let i=changes.length-1;i>=0;i--){
  if(changes[i]<=start)break;
  if(changes[i]<=date)return changes[i];
 }
 return start;
}

function parseBoundaries(value:unknown){
 if(!Array.isArray(value))throw Error('历史疆界须为分期数组');
 let lastEnd=-Infinity;
 for(const {from,until,territories} of value as HistoricalBoundaryPeriod[]){
  const start=dateValue(from),end=dateValue(until);
  if(start>=end||start<lastEnd)throw Error('疆界分期须按日期排序且不能重叠');
  lastEnd=end;
  if(!Array.isArray(territories)||!territories.length)throw Error('疆界分期缺少领土');
  const ids=new Set<string>();
  for(const {id,rings} of territories){
   if(typeof id!=='string'||!id.trim()||ids.has(id))throw Error('同一分期的领土 ID 须唯一');
   ids.add(id);
   if(!Array.isArray(rings)||!rings.length)throw Error('领土缺少边界环');
   for(const ring of rings){
    if(!Array.isArray(ring)||ring.length<4||ring.some(point=>!Array.isArray(point)||point.length!==2||point.some(n=>!Number.isFinite(n)||Math.abs(n)>worldEdge)))throw Error('边界须为 EPSG:3857 米坐标');
    const first=ring[0],last=ring[ring.length-1];
    if(first[0]!==last[0]||first[1]!==last[1])throw Error('边界环必须闭合');
   }
  }
 }
 return value as HistoricalBoundaryPeriod[];
}

function dateValue(value:unknown){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('日期须使用 YYYY-MM-DD');
 const date=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw Error('无效的公历日期：'+value);
 return date.getTime();
}

function parseEvents(value:unknown,bounds?:{startDate:string;endDate:string}):HistoricalEvent[]{
 if(!Array.isArray(value))throw Error('历史事件须为数组');
 const ids=new Set<string>();
 return value.map((entry:unknown)=>{
  if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('无效的历史事件');
  const {id,date,until,title,groupTitle,description,coordinates,source,series,additionalSources,kind,canonicalId,geometryRef}=entry as HistoricalEvent;
  const {illustration}=entry as HistoricalEvent;
  if(illustration!==undefined){
   const valid=(s:unknown,n:number)=>typeof s==='string'&&!!s.trim()&&[...s].length<=n&&!/[\r\n]/.test(s);
   if(!illustration||typeof illustration.sha256!=='string'||!/^[a-f0-9]{64}$/.test(illustration.sha256)||
    !valid(illustration.title,16)||!valid(illustration.caption,24)||!valid(illustration.credit,32)||
    !valid(illustration.source,2048)||URL.parse(illustration.source)?.protocol!=='https:')
    throw Error('无效的事件史料图 '+id);
  }
  if(kind!==undefined&&!isEventKind(kind))throw Error('无效的事件标记类别 '+id);
  for(const ref of [canonicalId,geometryRef])if(ref!==undefined&&(typeof ref!=='string'||!ref.trim()))throw Error('无效的事件引用 '+id);
  if(typeof id!=='string'||!id.trim()||ids.has(id.trim()))throw Error('历史事件 ID 须唯一且非空');
  if(typeof title!=='string'||!title.trim())throw Error('历史事件缺少标题');
  if(description!==undefined&&(typeof description!=='string'||!description.trim()))throw Error('历史事件描述须为非空文字：'+id);
  const start=dateValue(date);
  if(bounds&&(date<bounds.startDate||date>bounds.endDate))throw Error('历史事件日期超出项目时间轴：'+id);
  if(until!==undefined&&dateValue(until)<=start)throw Error('历史事件的显示结束日须晚于发生日：'+id);
  if(!Array.isArray(coordinates)||coordinates.length!==2||!coordinates.every(Number.isFinite)||
   Math.abs(coordinates[0])>180||Math.abs(coordinates[1])>85.05112878)throw Error('历史事件须提供有效的经纬度：'+id);
  if(typeof source!=='string'||URL.parse(source)?.protocol!=='https:')throw Error('历史事件须提供 HTTPS 史料链接：'+id);
  if(series!==undefined&&(typeof series!=='string'||!series.trim()))throw Error('历史事件系列无效：'+id);
  if(additionalSources!==undefined&&(!Array.isArray(additionalSources)||
    !additionalSources.every(url=>typeof url==='string'&&URL.parse(url)?.protocol==='https:')))
   throw Error('事件补充史料须为 HTTPS 链接：'+id);
  ids.add(id.trim());
  return {id:id.trim(),date,title:title.trim(),...(typeof groupTitle==='string'&&groupTitle?{groupTitle}:{}),...(description===undefined?{}:{description:description.trim()}),
   ...(kind?{kind}:{}),...(canonicalId?{canonicalId}:{}),...(geometryRef?{geometryRef}:{}),
   ...(illustration?{illustration}:{}),
   ...(series===undefined?{}:{series}),...(additionalSources===undefined?{}:{additionalSources}),
   coordinates,source,...(until===undefined?{}:{until})};
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}

export function parseHistoricalEventField(value:unknown){
 const field=value as {schemaVersion?:unknown;events?:unknown}|null;
 if(field?.schemaVersion!==1)throw Error('无效的历史事件场版本');
 const events=parseEvents(field.events);
 const length=(s:string)=>[...s.replace(/\s/g,'')].length;
 for(const e of events){
  if(e.series!=='us-westward')continue;
  const text=e.description??'';
  if(length(e.title)<5||length(e.title)>18||length(text)<65||length(text)>96||
    /[\r\n]/.test(e.title+text)||!/[。！？]$/.test(text))
   throw Error('西进事件场文案无效 '+e.id+'，标题 5–18 字，正文 65–96 字，单行并以句末标点结束');
 }
 return {schemaVersion:1 as const,events};
}

export function historicalTimelineEvents(timeline:HistoricalTimeline,shared:readonly HistoricalEvent[]){
 return timeline.events??shared.filter(event=>event.date>=timeline.startDate&&event.date<=timeline.endDate);
}

export function historicalEventsAt(timeline:HistoricalTimeline,date:string,events:readonly HistoricalEvent[]=timeline.events??[]){
 const time=dateValue(date);
 const daysPerSecond=(dateValue(timeline.endDate)-dateValue(timeline.startDate))/calendarDayMs/(timeline.duration-1);
 // Give a point event at least two seconds at the project's playback speed.
 const defaultDuration=Math.ceil(daysPerSecond*2)*calendarDayMs;
 return events.filter(event=>event.date<=date&&
  (event.until===undefined?time-dateValue(event.date)<defaultDuration:date<event.until));
}

export function parseHistoricalTimeline(value:unknown):HistoricalTimeline{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('缺少历史地图时间轴');
 const {title,startDate,endDate,fps,resolution,viewBounds,boundaries,events,regionCountry,terrainPrediction,landView}=value as HistoricalTimeline;
 const {topicId}=value as HistoricalTimeline;
 if(topicId!==undefined&&!validTopicId(topicId))throw Error('专题编号无效');
 const opening=parseOpening((value as HistoricalTimeline).opening);
 const credits=parseCredits((value as HistoricalTimeline).credits);
 const direction=parseDirection((value as HistoricalTimeline).direction);
 const usLand=usesUsLand({regionCountry,direction,landView});
 const sidebar=(value as HistoricalTimeline).sidebar;
 let shots=direction?parseShots((value as HistoricalTimeline).shots,startDate,endDate):undefined;
 // Authoring files acquire their duration when the host resolves the event field.
 const duration=shots?shots.at(-1)!.end/fps:(value as HistoricalTimeline).duration??(direction?2:NaN);
 if(typeof title!=='string'||!title.trim())throw Error('缺少片名');
 if(dateValue(startDate)>=dateValue(endDate))throw Error('结束日期须晚于开始日期');
 if(!Number.isFinite(duration)||duration<2||!Number.isInteger(fps)||fps<1||fps>120)throw Error('片长至少 2 秒，帧率须为 1–120 的整数');
 if(!Array.isArray(resolution)||resolution.length!==2||resolution.some(size=>!Number.isInteger(size)||size<16||size>4096||size%2))throw Error('分辨率须为 16–4096 的偶数宽高');
 if(!Array.isArray(viewBounds)||viewBounds.length!==4||!viewBounds.every(Number.isFinite))throw Error('镜头范围须为西、南、东、北经纬度');
 const [west,south,east,north]=viewBounds;
 if(west<-180||east>180||south<-84||north>84||west>=east||south>=north||east-west>160)throw Error('镜头范围超出可用经纬度');
 if(regionCountry!==undefined&&(typeof regionCountry!=='string'||!regionCountry.trim()))throw Error('政权 ID 无效');
 if(terrainPrediction!==undefined&&((terrainPrediction!==westwardTerrainId&&terrainPrediction!=='westward-240m')||!usLand))throw Error('120 米预测高程仅适用于美国西进项目');
 if(landView!==undefined&&(!landViews.includes(landView)||!usLand))throw Error('无效的北美土地专题');
 for(const [event,m] of Object.entries(direction?.markers??{})){
  if(m.inset&&(!topicId||!validPhotoId(event)))throw Error('无效的局部图片事件编号 '+event);
 }
 if(direction?.records&&!usLand)throw Error('美国地块数据与政权不符');
 const parsedEvents=events===undefined?undefined:parseEvents(events,{startDate,endDate});
 const kinds=new Map(parsedEvents?.map(e=>[e.id,e.kind]));
 // Older project snapshots have space for the letter alone. Rebuild
 // bearings once, without changing the saved cameras or the input object.
 if(shots&&
  shots.some(s=>s.entry?.pin&&s.entry.pin.kind!==kinds.get(s.ids[0]))&&
  shots.every(s=>s.entry?s.phase==='read'&&s.entry.pin:s.phase==='opening'||s.phase==='ending')){
  shots=shots.map(s=>s.entry?{...s,entry:{...s.entry}}:s);
  planEventPins(shots,resolution,parsedEvents);
 }
 return {title:title.trim(),startDate,endDate,duration,fps,resolution,viewBounds,...(topicId?{topicId}:{}),
  ...(opening?{opening}:{}),
  ...(credits?{credits}:{}),
  ...(sidebar===undefined?{}:{sidebar:validateSidebar(sidebar)}),
  ...(direction?{direction}:{}),...(shots?{shots}:{}),
  ...(boundaries===undefined?{}:{boundaries:parseBoundaries(boundaries)}),
  ...(parsedEvents?{events:parsedEvents}:{}),...(regionCountry===undefined?{}:{regionCountry}),
  ...(landView?{landView}:{}),...(terrainPrediction?{terrainPrediction:westwardTerrainId}:{})};
}

export function historicalBoundaryAt(timeline:HistoricalTimeline,date:string){
 const periods=timeline.boundaries??[];
 let low=0,high=periods.length;
 while(low<high){
  const middle=(low+high)>>>1;
  if(periods[middle].from<=date)low=middle+1;else high=middle;
 }
 const period=periods[low-1];
 return period&&date<period.until?period:undefined;
}

export function parseHistoricalProject(value:unknown):VideoProject&{payload:HistoricalTimeline}{
 const project=value as Partial<VideoProject>|null;
 if(project?.modeId!==historicalModeId||project.schemaVersion!==1)throw Error('无效的历史地图项目');
 return {modeId:historicalModeId,schemaVersion:1,payload:parseHistoricalTimeline(project.payload)};
}

// A saved project or an older director can carry a full shot list without
// semantic keys. Restore metadata from Core once, never during drawing.
export async function loadHistoricalProject(value:unknown,query:()=>Promise<{events:MapEventItem[]}>){
 const project=parseHistoricalProject(value);
 const t=project.payload;
 const series=t.direction?.series;
 if(!series||!t.events?.some(e=>e.series===series&&!e.kind))return project;
 const field=await query();
 const index=new Map(field.events.map(e=>[e.id,e]));
 const events=t.events.map(e=>{
  const match=index.get(e.id);
  if(e.series!==series||match?.series!==series||!match.kind||match.date!==e.date)return e;
  return {...e,kind:e.kind??match.kind,canonicalId:e.canonicalId??match.canonicalId,
   geometryRef:match.geometryRef??e.geometryRef,illustration:e.illustration??match.illustration};
 });
 return parseHistoricalProject({...project,payload:{...t,events}});
}

/** Hold the final day so it appears in the last encoded frames. */
export function historicalDateAt(timeline:HistoricalTimeline,time:number){
 if(!Number.isFinite(time))throw Error('无效的时间轴位置');
 if(timeline.shots)return journeyAt(timeline,time)!.date;
 const start=dateValue(timeline.startDate),end=dateValue(timeline.endDate);
 const progress=Math.min(1,Math.max(0,time/(timeline.duration-1)));
 const dayOffset=Math.floor((end-start)/calendarDayMs*progress);
 return new Date(start+dayOffset*calendarDayMs).toISOString().slice(0,10);
}
