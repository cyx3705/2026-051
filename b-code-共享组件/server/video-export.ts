// Shared Node entry. Keep mode projects, storage and driver dependencies in the caller.
export {withRenderPage,type PageOptions} from './video/browser.js';
export {exportCanvasVideo,type MovieOptions} from './video/canvas.js';
export {independentWorkers,streamCanvasFrames,warmCanvasEncoder} from './video/frames.js';
export {exportSegmentedVideo,capWorkersForVram,calibratedWorkerCeiling,exportSegmentFrames,exportLaneCuts} from './video/segments.js';
export type {SegmentOptions,SegmentReport,ExportLaneService} from './video/segment-types.js';
export {availableMiB,hostHeapArgument,planExportMemory,retryExportMemory} from './video/memory.js';
