import {RiverProjection} from '../../map/river-projection.js';
import {drawRiverNames} from '../../map/river-labels.js';
export const presentation={drawRiverNames,createRiverProjection:()=>new RiverProjection(new URL('./worker.js',import.meta.url).href)};
