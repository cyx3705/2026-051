import {eventLetters,type HistoryShot} from './journey.js';
import type {Point} from '../src/engine-types.js';
import type {HistoricalEvent} from './project.js';
import {layoutEventPins} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-pins.js';

// The director owns the slots, camera track and the space occupied by its sidebar.
export function planEventPins(shots:HistoryShot[],resolution:Point,events:readonly HistoricalEvent[]=[]){
 const reads=shots.filter(s=>s.entry);
 const kinds=new Map(events.map(e=>[e.id,e.kind]));
 const targets=reads.map(s=>({coordinates:s.entry!.coordinates,kind:kinds.get(s.ids[0])}));
 const pins=layoutEventPins(targets,shots,resolution,{
  offset:shots.indexOf(reads[0]),count:eventLetters.length,rightInset:616,
 });
 reads.forEach((s,i)=>s.entry!.pin=pins[i]);
}
