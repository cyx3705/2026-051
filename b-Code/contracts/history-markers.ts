import {eventLetters,previewCamera,type HistoryShot} from './journey.js';
import {eventPanelLayout} from './history-panel.js';
import type {Camera,Point} from '../src/engine-types.js';
import type {HistoricalEvent} from './project.js';
import {layoutEventPins} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-pins.js';

// Reuse the director's editor windows when migrating older camera tracks.
export function cameraWindows(resolution:Point){
 return [1280,1536,1920].map(w=>{
  const h=w*9/16,right=Math.min(w-370,eventPanelLayout(w,h,h-318).left);
  return {resolution:[w,h] as Point,camera:(c:Camera)=>previewCamera(c,resolution,w,h,396,right)};
 });
}

// The director owns the slots, camera track and the space occupied by its sidebar.
export function planEventPins(shots:HistoryShot[],resolution:Point,events:readonly HistoricalEvent[]=[],
 previews=cameraWindows(resolution)){
 const reads=shots.filter(s=>s.entry);
 const kinds=new Map(events.map(e=>[e.id,e.kind]));
 const targets=reads.map(s=>({coordinates:s.entry!.coordinates,kind:kinds.get(s.ids[0])}));
 const pins=layoutEventPins(targets,shots,resolution,{
  offset:shots.indexOf(reads[0]),count:eventLetters.length,rightInset:1920-eventPanelLayout(1920,1080).left,
  previews,
 });
 reads.forEach((s,i)=>s.entry!.pin=pins[i]);
}
