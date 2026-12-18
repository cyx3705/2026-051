import type {IncomingMessage,ServerResponse} from 'node:http';
import type {MapAppearance} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/map-appearance.js';
import type {RenderPage,BrowserDriver} from './browser.js';
import type {createLaneEncoder,LaneSegmentTimings} from './lane-encoder.js';
import type {planExportMemory} from './memory.js';
import type {VideoSize} from './encoder.js';

export interface ViewOptions {projection?:'globe'|'flat';globeLighting?:'studio'|'solar'}
export interface FrameConfig extends ViewOptions {width:number;height:number;introHud?:boolean}
export interface FrameTimings {assetWaitMs:number;simWaitMs:number;composeMs:number}

/** A mode owns and validates its payload. Version 1 describes this envelope. */
export interface VideoProject {
 modeId:string;
 schemaVersion:1;
 payload:unknown;
}

/** One browser rendering surface, shared by the encoder and the selected mode. */
export interface VideoRenderAPI {
 frameTimings?:FrameTimings;
 introDuration?:number;
 outroDuration?:number;
 loadVideoProject(project:VideoProject,config:FrameConfig):Promise<void>;
 renderAt(time:number,config:FrameConfig,nextTime?:number,reuseConfig?:boolean):Promise<void>;
 renderIntroAt?(time:number,config:FrameConfig,gazeOnly?:boolean):Promise<void>;
 renderOutroAt?(time:number,config:FrameConfig,endTime?:number):Promise<void>;
 advanceFrames?(start:number,begin:number,end:number,fps:number,config:FrameConfig):Promise<void>;
 captureExportCheckpoint?(url:string):Promise<void>;
 restoreExportCheckpoint?(url:string):Promise<void>;
 dispose():void;
}

export interface ExportLaneService<Page> {
 configure(params:URLSearchParams,channelUrl:string):void;
 dispatch(path:string,request:IncomingMessage,response:ServerResponse):boolean;
 isError(text:string):boolean;
 finish?(page:Page):Promise<{key:string;metadata:Record<string,unknown>;page:Record<string,unknown>}>;
 close():void;
}

type Lane=ReturnType<typeof createLaneEncoder>;
export interface LaneHandle {
 evaluate<A,R>(fn:(lane:Lane,arg:A)=>R|Promise<R>,arg:A):Promise<R>;
 evaluate<R>(fn:(lane:Lane)=>R|Promise<R>):Promise<R>;
 dispose():Promise<void>;
}
export interface LanePage extends RenderPage {
 on(event:'pageerror',fn:(error:Error)=>void):unknown;
 on(event:'crash',fn:()=>void):unknown;
 on(event:'console',fn:(msg:{type():string;text():string})=>void):unknown;
 context():{close():Promise<void>};
 evaluate<A,R>(fn:(arg:A)=>R|Promise<R>,arg:A):Promise<R>;
 evaluate<R>(fn:()=>R|Promise<R>):Promise<R>;
 evaluateHandle(fn:typeof createLaneEncoder,arg:Parameters<typeof createLaneEncoder>[0]):Promise<LaneHandle>;
}
export interface LaneBrowser<P extends LanePage> extends BrowserDriver<P>{
 once(event:'disconnected',fn:()=>void):unknown;
 off(event:'disconnected',fn:()=>void):unknown;
}

export interface SegmentReport<M=unknown> {
 streams?:{videoCodec:string;audioCodec:string|null};
 music?:M[];
 clips:{file:string;frames:number;sha:string;elapsedMs?:number;worker?:number}[];
 completedFrames?:number;
 timing?:{workers:number;prefixMs:number;checkpointsSaved:number;checkpointsRestored:number;frameSegments:number;
  memoryAttempts?:ReturnType<typeof planExportMemory>[];wallMs?:number;finalMuxValidateMs?:number;segments?:Record<string,LaneSegmentTimings>};
}

export interface SegmentOptions<P extends LanePage,M> extends VideoSize {
 start:number;duration:number;includeIntro:boolean;includeOutro:boolean;workers?:number;
 exportStarted:number;modeId:string;identity:string;title:string;
 renderUrl:string;payloadUrl:string|null;appearance:MapAppearance;baseView:ViewOptions;
 runtime:string;folder:string;final:string;targetCover:string;
 record:SegmentReport<M>;timingReport?:SegmentReport;
 save():Promise<void>;
 hashFile(file:string,signal:AbortSignal):Promise<string>;
 launchRenderBrowser(args:string[]):Promise<LaneBrowser<P>>;
 openLane?():ExportLaneService<P>;
 needsReplay?(frame:FrameConfig):boolean;
 soundtrack?(output:string,times:{totalVideoDuration:number;startOffset:number;introDuration:number},signal:AbortSignal):Promise<M[]>;
 coverPathFor4x3(path:string):string;
 afterVideo?(video:string,page?:P,coverPath?:string,coverPath4x3?:string):Promise<void>;
 prepareCover?(firstClip:string,folder:string,output:string,page:P):Promise<{coverPath4x3?:string}>;
}
