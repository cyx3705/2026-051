export type {BattleGuidance,CityAttackPlan,DirectorAdvance,DirectorController,RenderAPI,SharedMapFrame} from '../../video/contracts/director.js';
import type {VideoProject} from './video-mode.js';
export type {VideoProject,VideoRenderAPI} from './video-mode.js';
export const PROTOCOL_VERSION = 1;
export interface Camera { x:number; y:number; scale:number }
export type Point = [number,number];
export type Bounds = [number,number,number,number];
export interface ComputeRequest { version:1; id:number; operation:string; params:Record<string,string>; payloadBytes:0 }
export interface ComputeResponse { version:1; id:number; outcome:0|1|2|3|4|5; encoding:0|1|2|3; metadata:Record<string,string>; payloadBytes:number }
export interface ViewSettings { camera?:Camera; projection?:'globe'|'flat'; globeLighting?:'studio'|'solar'; globeAtmosphere?:boolean; sunLon?:number; sunLonFromScene?:boolean; layers?:Record<string,boolean>; range?:number; intensity?:number; sourceStrength?:number; displayQuality?:number; contourDetail?:boolean; terrainFractal?:boolean; phaseShift?:number; bendScale?:number; crossSamples?:boolean; layer?:string; frontLayer?:string; glowStyle?:number; situationStyle?:number; boundaryYear?:number; boundaryScale?:number; regionTimeline?:boolean; regionYear?:number; regionFill?:boolean; cityTimeline?:boolean; cityYear?:number; highlightCountry?:string; highlightColor?:[number,number,number]; soloHighlight?:boolean; hideSituationHud?:boolean; hideCornerHud?:boolean; hideEventBar?:boolean }
export interface ExportConfig { start?:number; duration?:number; width?:number; height?:number; fps?:number; workers?:number; output?:string; resume?:boolean; skipIntro?:boolean; skipOutro?:boolean; project?:VideoProject|string; script?:unknown; view?:ViewSettings; timingReference?:string }
export interface StillStrip { x:number; fullWidth:number }
export interface StillElevation { width:number; height:number; bounds:Bounds; spacing:number }
export interface FrameConfig extends ViewSettings {
 width:number; height:number; introHud?:boolean; overlay?:boolean; renderSurface?:boolean; stillStrip?:StillStrip;
}
export interface FrameTimings { assetWaitMs:number; simWaitMs:number; composeMs:number }
export type TaskState='queued'|'running'|'completed'|'failed'|'cancelled';
export type TaskKind='export';
export interface TaskInfo { id:string; kind:TaskKind; state:TaskState; progress:number; message:string; output?:string; result?:unknown; created:string }
export interface RenderMusicSegment {
 track:string;
 videoStart:number;
 videoEnd:number;
 trackStart:number;
}
