import {intersectsEvent} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import type {Camera} from '../../b-code-共享组件/media/src/engine-types.js';
import type {GlobeCamera,GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {callTool} from '../../b-code-共享组件/contracts/tool-client.js';
import {historyTools as tools} from '../../b-code-共享组件/media/contracts/studio-tools.js';

import {calendarMonth,calendarYearStart,historicalEventsAt,historicalTimelineEvents,
 parseHistoricalEventField,type HistoricalEvent,type HistoricalTimeline} from '../contracts/project.js';
import {MonthlyEvents} from './monthly-events.js';

export async function queryHistoricalEvents(signal?:AbortSignal){
 const events:HistoricalEvent[]=[];
 let offset:number|undefined=0;
 do{
  const page=await callTool<{events:HistoricalEvent[];next?:number}>(tools.events,{offset,limit:1000},signal);
  events.push(...page.events);
  offset=page.next;
 }while(offset!==undefined);
 return parseHistoricalEventField({schemaVersion:1,events});
}

/** Event data and presentation state shared by the ordinary map and the history editor preview. */
export function createMapHistoricalEvents(view:{
 date():string|undefined;
 year():number|null;
 draw():void;
 loaded(count:number):void;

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
    entries=(await queryHistoricalEvents()).events;
    const renderer=await import('./events.js');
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
