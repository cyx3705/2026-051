import {calendarMonth,type HistoricalEvent} from '../contracts/project.js';

const displayMs=5000;

export class MonthlyEvents {
 private month?:number;
 private entries=new Map<string,{event:HistoricalEvent;expires:number}>();

 get active(){return this.month!==undefined;}

 advance(month:number,events:readonly HistoricalEvent[],now:number){
  if(this.month===month)return;
  if(this.month!==undefined&&month<this.month)this.reset();
  const first=this.month===undefined?month:this.month+1;
  this.month=month;
  this.visible(now);
  for(const event of events){
   const occurrence=calendarMonth(event.date);
   if(occurrence>=first&&occurrence<=month)this.entries.set(event.id,{event,expires:now+displayMs});
  }
 }

 visible(now:number){
  const events:HistoricalEvent[]=[];
  for(const [id,{event,expires}] of this.entries){
   if(now>=expires)this.entries.delete(id);
   else events.push(event);
  }
  return events;
 }

 nextExpiry(){
  return this.entries.values().next().value?.expires;
 }

 reset(){
  this.month=undefined;
  this.entries.clear();
 }
}
