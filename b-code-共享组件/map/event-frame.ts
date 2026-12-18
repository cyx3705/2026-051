import type {MapEventItem} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-map.js';
import type {EventKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import type {Point} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';

// Exactly one producer owns a frame. Only presentation is deduplicated.
// Runtime cues are ephemeral and never enter the historical repository.
export type EventSource='history'|'project'|'runtime';
export type EventStyle='surface'|'pin'|'caption'|'symbol';
export interface EventCue {
 id:string;
 canonicalId?:string;
 occurrence?:string|number;
 kind?:EventKind;
 /** Target in projected metres. Never write a director's target back to the record. */
 anchor:Point;
 style:EventStyle;
}
export interface EventView {
 eventsOverlay?:boolean;
 blend?:{events?:number};
 eventFrame?:EventFrame;
}
export class EventFrame {
 private seen=new Set<string>();
 /** Directed projects can supply the active subset to the native surface. */
 surface?:readonly MapEventItem[];
 readonly opacity:number;
 constructor(readonly source:EventSource,view:EventView){
  this.opacity=view.eventsOverlay===false?0:Math.max(0,Math.min(1,view.blend?.events??1));
 }
 submit<T extends EventCue>(source:EventSource,request:T){
  if(!request.id||!request.anchor.every(Number.isFinite))return;
  if(this.opacity<=0||this.source!==source)return;
  const key=JSON.stringify([request.canonicalId??request.id,request.occurrence??0]);
  if(this.seen.has(key))return;
  this.seen.add(key);
  return {...request,opacity:this.opacity};
 }
}

export function beginEventFrame(view:EventView,source:EventSource){
 return view.eventFrame=new EventFrame(source,view);
}
