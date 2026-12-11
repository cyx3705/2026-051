import type {Camera} from './engine-types.js';
import type {GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export {apiFetch} from '../../../2026-052-NomosCore/b-code-图引擎/src/api.js';
export {CountryFillGPU,HistoricalViewportDetail,fetchHistoricalPreview,fetchPackedHistoricalCountries,type HistoricalPreviewSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/src/country-assets.js';
export {type PackedCountries} from '../../../2026-052-NomosCore/b-code-图引擎/src/country-geometry.js';
export {deferBackgroundUploads} from '../../../2026-052-NomosCore/b-code-图引擎/src/frame-upload.js';
export {regionTime,regionReference,type RegionReferenceFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/region-window.js';
export {NomosCities} from '../../../2026-052-NomosCore/b-code-图引擎/src/cities.js';
export {type NomosGPU} from '../../../2026-052-NomosCore/b-code-图引擎/src/gpu.js';
export {type NomosLineFields} from '../../../2026-052-NomosCore/b-code-图引擎/src/line-fields.js';
export {SolarGaze} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
export {composeMapLayers} from '../../../2026-052-NomosCore/b-code-图引擎/src/map-compositor.js';
export {drawTerrainRelief,ensureRenderSurface} from '../../../2026-052-NomosCore/b-code-图引擎/src/render-surface.js';
export {createSettledHud,hudGroundScale} from '../../../2026-052-NomosCore/b-code-图引擎/src/map-hud.js';

export interface ProjectedEventBox {
 id:string;text:string;wx:number;wy:number;x:number;y:number;alpha:number;designScale:number;
}

export function normalizeEventBoxStyle(style:unknown){return typeof style==='string'?style:'1';}

export class MapEventBoxLayer {
 draw(ctx:CanvasRenderingContext2D,boxes:readonly ProjectedEventBox[],_camera:Camera,_frame:GlobeFrame|null,width:number,height:number,_style:string){
  ctx.save();
  ctx.font='600 13px Georgia, "Noto Serif SC", serif';
  ctx.textBaseline='middle';
  for(const b of boxes){
   if(b.x<0||b.x>width||b.y<0||b.y>height)continue;
   const tw=ctx.measureText(b.text).width;
   ctx.globalAlpha=b.alpha;
   ctx.fillStyle='rgba(244, 239, 228, 0.92)';
   ctx.strokeStyle='#8c6b32';
   ctx.fillRect(b.x-tw/2-8,b.y-12,tw+16,24);
   ctx.strokeRect(b.x-tw/2-8,b.y-12,tw+16,24);
   ctx.fillStyle='#1e2421';
   ctx.fillText(b.text,b.x-tw/2,b.y);
  }
  ctx.restore();
 }
 dispose(){}
}
