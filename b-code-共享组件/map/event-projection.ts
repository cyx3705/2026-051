import type {Camera,MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {GlobeCamera,GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
const clamp01=(x:number)=>Math.max(0,Math.min(1,x));
export function projectEventPoint(
  wx: number,
  wy: number,
  camera: Camera,
  w: number,
  h: number,
  globe?: GlobeCamera | null,
  gFrame?: GlobeFrame | null
): { x: number; y: number; visible: boolean; limb?: number } {
  if (globe && gFrame) {
    const pr = globe.projectMercator(wx, wy, gFrame);
    return { x: pr.x, y: pr.y, visible: pr.visible && pr.limb >= -0.08, limb: pr.limb };
  }
  return { x: (wx - camera.x) / camera.scale + w / 2, y: (camera.y - wy) / camera.scale + h / 2, visible: true };
}

export function projectEventAnchor(
  wx: number,
  wy: number,
  camera: Camera,
  state: MapState,
  rw: number,
  rh: number
) {
  const p=projectEventPoint(wx,wy,camera,rw,rh,state.globe,state.globeFrame);
  return withHorizonFade(p);
}

export function withHorizonFade(p:{x:number;y:number;visible:boolean;limb?:number}){
  const f=clamp01(((p.limb??1)-.015)/.145);
  return {...p,visible:p.visible&&f>0,limb:f*f*(3-2*f)};
}
