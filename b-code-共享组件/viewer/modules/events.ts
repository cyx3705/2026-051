import {beginEventFrame} from '../../map/event-frame.js';
import {buildEventSpecs} from '../../map/event-specs.js';
export const presentation={beginEventFrame,buildEventSpecs,loadEventSurface:()=>import('../../map/event-surface.js')};
