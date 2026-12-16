import {intersectsEvent} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/event-kinds.js';
import type {Camera} from '../src/engine-types.js';
import type {GlobeCamera,GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {apiFetch} from '../src/viewer-runtime.js';
import {calendarMonth,calendarYearStart,historicalEventsAt,historicalEventsEndpoint,historicalTimelineEvents,
 parseHistoricalEventField,type HistoricalEvent,type HistoricalTimeline} from '../contracts/project.js';
import {MonthlyEvents} from './monthly-events.js';

/** Event data and presentation state shared by the ordinary map and the history editor preview. */
export function createMapHistoricalEvents(view:{
 date():string|undefined;
 year():number|null;
 draw():void;
 loaded(count:number):void;
 fetch?:typeof fetch;
}){
 const monthly=new MonthlyEvents();
 let monthTimer:ReturnType<typeof setTimeout>|undefined;
 let entries:HistoricalEvent[]=[];
 let project:HistoricalTimeline|undefined;
 let layer:ReturnType<typeof import('./events.js').createHistoricalEventLayer>|undefined;
 let request:Promise<void>|undefined;

 function activeEvents(){
  if(monthly.active)return monthly.visible(performance.now());
  const date=view.date();
  if(date){
   if(project&&date>=project.startDate&&date<=project.endDate){
    return historicalEventsAt(project,date,historicalTimelineEvents(project,entries));
   }
   return entries.filter(event=>intersectsEvent(event,date,date));
  }
  const year=view.year();
  if(year===null)return [];
  const from=calendarYearStart(year),until=calendarYearStart(year+1);
  return entries.filter(event=>event.date<until&&intersectsEvent(event,from));
 }

 function scheduleMonthExpiry(){
  clearTimeout(monthTimer);
  const next=monthly.nextExpiry();
  if(next!==undefined)monthTimer=setTimeout(()=>{
   monthly.visible(performance.now());
   view.draw();
   scheduleMonthExpiry();
  },Math.max(1,Math.ceil(next-performance.now())));
 }

 return {
  get entries():readonly HistoricalEvent[]{return entries;},
  get ready(){return layer!==undefined;},
  setProject(timeline:HistoricalTimeline|undefined){project=timeline;},
  load(){
   request??=(async()=>{
    const [response,renderer]=await Promise.all([(view.fetch??apiFetch)(historicalEventsEndpoint),import('./events.js')]);
    if(!response.ok)throw Error('历史事件场读取失败');
    entries=parseHistoricalEventField(await response.json()).events;
    layer??=renderer.createHistoricalEventLayer();
    view.loaded(entries.length);
    view.draw();
   })().finally(()=>{request=undefined;});
   return request;
  },
  advanceMonth(date:string){
   const source=view.date()?project?.events??entries:entries;
   monthly.advance(calendarMonth(date),source,performance.now());
   scheduleMonthExpiry();
  },
  resetMonth(){
   monthly.reset();
   clearTimeout(monthTimer);
  },
  draw(ctx:CanvasRenderingContext2D,camera:Camera,globe:GlobeCamera,frame:GlobeFrame|null,width:number,height:number,style:unknown){
   layer?.draw(ctx,activeEvents(),camera,globe,frame,width,height,style);
  },
 };
}
