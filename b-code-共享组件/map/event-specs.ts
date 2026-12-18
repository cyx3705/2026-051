import {groupEventLabels} from './event-groups.js';
import type {SurfaceEventSpec} from './event-surface.js';
import {intersectsEvent,visibleOccurrences} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import type {Camera,MapEventItem,MapPoint} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {DEG,lonLatToMercator,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

export function buildEventSpecs(frame:GlobeFrame|null,camera:Camera,state:MapState,
    loadedEventsCache:MapEventItem[]|null,
    projectPoint:(xy:MapPoint,frame:GlobeFrame|null,camera:Camera,state:MapState)=>[number,number]|null):SurfaceEventSpec[] {
    const pass=state.eventFrame;
    if (!pass?.opacity || pass.source==='runtime') return [];
    const targetDate = state.historyDate ?? null;
    const active = pass.source==='project' ? pass.surface : targetDate
      ? loadedEventsCache?.filter(ev => intersectsEvent(ev,targetDate,targetDate))
      : loadedEventsCache?.slice(0, 12);
    if(!active?.length)return [];
    const viewScale = frame?.scale ?? camera.scale;
    const focus = pass.source==='history'&&state.focusedEventId && active.find(ev=>ev.id===state.focusedEventId);
    const captions = focus ? [focus] : groupEventLabels(visibleOccurrences(active),ev=>{
      const {x,y}=lonLatToMercator(ev.coordinates[0]*DEG,ev.coordinates[1]*DEG);
      const pt=projectPoint([x,y],frame,camera,state);
      return pt&&pt[0]>=0&&pt[0]<=state.width&&pt[1]>=0&&pt[1]<=state.height?pt:null;
    });
    return captions.flatMap<SurfaceEventSpec>(ev => {
      const { x: wx, y: wy } = lonLatToMercator(ev.coordinates[0] * DEG, ev.coordinates[1] * DEG);
      const cue=pass.submit(pass.source,{id:ev.id,canonicalId:ev.canonicalId,occurrence:ev.date,
        kind:ev.kind,style:'surface',anchor:[wx,wy]});
      if(!cue)return [];
      return {
        id: cue.id,
        kind: cue.kind,
        text: ev.title,
        subtext: ev.date,
        wx,
        wy,
        alpha: cue.opacity,
        curvature: 0,
        sideSign: 1,
        fallbackSide: 0,
        worldMeterPerDesignPx: Math.max(300, viewScale * 0.9),
      };
    });
  };
