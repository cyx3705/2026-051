import type {PhotoEdit} from '../../../b-code-拍照模式/contracts/country-photo.js';
import {mapAppearance,type MapAppearance} from '../contracts/map-appearance.js';
import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX} from '../../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

export type Point=[number,number];
export type Bounds=[number,number,number,number];
export type Camera={x:number;y:number;scale:number};

export interface StillElevation {
 width:number;
 height:number;
 spacing:number;
 bounds:Bounds;
}

export interface ViewSettings extends MapAppearance {
 dataset?:string;
 projection?:'globe'|'flat';
 globeLighting?:'studio'|'solar';
 globeAtmosphere?:boolean;
 sunLon?:number;
 camera?:Camera;
 administrativeLabelScale?:number;
 layers?:Record<string,boolean>;
 displayQuality?:number;
 contourDetail?:boolean;
 terrainFractal?:boolean;
 terrainSuperResolution?:boolean;
 phaseShift?:number;
 range?:number;
 bendScale?:number;
 intensity?:number;
 sourceStrength?:number;
 crossSamples?:boolean;
 boundaryYear?:number;
 boundaryScale?:number;
 regionFill?:boolean;
 regionTimeline?:boolean;
 regionYear?:number;
 layer?:string;
 frontLayer?:string;
 glowStyle?:number;
 situationStyle?:number;
}

export type EventImage={event:string;title:string;src:string};
export interface FrameConfig extends ViewSettings {
 exportFrames?:{first:number;end:number};
 historySidebar?:import('../../../b-code-历史地图/contracts/history-sidebar.js').HistorySidebar;
 eventImages?:EventImage[];
 globePitch?:number;
 width:number;
 height:number;
 stillStrip?:{x:number;fullWidth:number};
 highlightCountry?:string;
 highlightColor?:[number,number,number];
 hideCornerHud?:boolean;
 hideSituationHud?:boolean;
 hideEventBar?:boolean;
 showArrows?:boolean;
 cityTimeline?:boolean;
 photoEdits?:PhotoEdit[];
 customNames?:Record<string,string>;
 photoDate?:string;
}

export interface VideoProject<TPayload=unknown> {
 modeId:string;
 schemaVersion:1;
 payload:TPayload;
}

export interface VideoRenderAPI {
 loadVideoProject(project:VideoProject,config:FrameConfig):Promise<void>;
 renderAt(time:number,config?:FrameConfig,next?:number,reuse?:boolean):Promise<void>;
 dispose():void;
}

export interface PreparedVideo {
 title:string;
 duration:number;
 fps:number;
 resolution:[number,number];
 includeIntro:boolean;
 identity:unknown;
 persistedView?:Partial<ViewSettings>;
 stage(folder:string):Promise<string>;
 fingerprint:{files:string[];viewerEntry:string};
}

export interface VideoHostMode {
 id:string;
 prepare(payload:unknown,settings:Record<string,unknown>|null):Promise<PreparedVideo>;
}

export type {MapState} from '../../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

export interface CountryDirectoryEntry {
 id:string;
 name:string;
 bounds:Bounds;
 components:{bounds:Bounds;first:number;count:number}[];
}

export const MAP_OVERLAY_KEYS=[
 'heightOverlay','landscapeOverlay','economyOverlay','boundaryOverlay',
 'frontfieldOverlay','trafficOverlay','populationOverlay','buildingOverlay','ethnicityOverlay','dividesOverlay','cities','borders','regionFill','waterOverlay','eventOverlay',
] as const;

export const DEFAULT_TERRAIN_LAYERS={heightOverlay:true,landscapeOverlay:true} as const;

/** Accept legacy frame flags as well as current Core view settings. */
export function historicalLayerSettings(config:Pick<FrameConfig,'layers'|'regionFill'>){
 const flags=config.layers??{};
 const layers:Record<string,boolean>={};
 if(typeof config.regionFill==='boolean')layers.regionFill=config.regionFill;
 for(const key of MAP_OVERLAY_KEYS)if(typeof flags[key]==='boolean')layers[key]=flags[key];
 for(const key of ['height','landscape','economy','water','divides','traffic','population','ethnicity']){
  if(typeof flags[key]==='boolean')layers[key+'Overlay']=flags[key];
 }
 if(typeof flags.events==='boolean')layers.eventOverlay=flags.events;
 return layers;
}

export function viewerSettingsToView(saved:Record<string,unknown>|null|undefined):ViewSettings{
 if(!saved||typeof saved!=='object')return {};
 const num=(k:string,min:number,max:number)=>{const v=saved[k];return typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:undefined;};
 const bool=(k:string)=>typeof saved[k]==='boolean'?(saved[k] as boolean):undefined;
 const layers:Record<string,boolean>={};
 const nested=saved.layers&&typeof saved.layers==='object'?saved.layers as Record<string,boolean>:{};
 Object.assign(layers,historicalLayerSettings({layers:saved as Record<string,boolean>}),historicalLayerSettings({layers:nested}));
 const sunLon=num('sunLon',-180,180),displayQuality=num('displayQuality',DISPLAY_QUALITY_MIN,DISPLAY_QUALITY_MAX);
 const terrainSuperResolution=bool('terrainSuperResolution'),terrainFractal=bool('terrainFractal');
 return {
  ...mapAppearance(saved),
  ...(saved.projection==='globe'||saved.projection==='flat'?{projection:saved.projection}:{}),
  ...(saved.globeLighting==='studio'||saved.globeLighting==='solar'?{globeLighting:saved.globeLighting}:{}),
  ...(sunLon!==undefined?{sunLon}:{}),
  ...(displayQuality!==undefined?{displayQuality}:{}),
  ...(terrainFractal!==undefined?{terrainFractal}:{}),
  ...(terrainSuperResolution!==undefined?{terrainSuperResolution}:{}),
  ...(Object.keys(layers).length?{layers}:{}),
 };
}
