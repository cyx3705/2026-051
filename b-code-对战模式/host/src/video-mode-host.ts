import type {VideoHost} from '../contracts/video-mode.js';
import type {ExportLaneService as HostLane} from '../../../b-code-共享组件/server/video-export.js';
import type {Page} from 'playwright';
import type {FrameConfig,RenderMusicSegment,ViewSettings} from '../contracts/index.js';

export type ExportLaneService=HostLane<Page>;
export interface PreparedVideo {
 title:string;
 duration:number;
 fps:number;
 resolution:readonly [number,number];
 includeIntro:boolean;
 includeOutro?:boolean;
 persistedView?:ViewSettings;
 view?:ViewSettings;
 identity:unknown;
 /** Write the browser-readable payload once for all lanes. Null selects a bundled scene. */
 stage(folder:string,title:string):Promise<string|null>;
 needsReplay?(frame:FrameConfig):boolean;
 openLane?(url:string):ExportLaneService;
 fingerprint:{files:string[];directories?:string[];viewerEntry?:string;backend?:string;trafficRevision?:string};
 soundtrack?(output:string,times:{totalVideoDuration:number;startOffset:number;introDuration:number},signal:AbortSignal):Promise<RenderMusicSegment[]>;
}
export interface VideoHostMode {
 id:string;
 resolvePayloadPaths?(payload:unknown,directory:string):unknown;
 prepare(payload:unknown,settings:Record<string,unknown>|null,host:VideoHost,sourceFile?:string):Promise<PreparedVideo>;
}
