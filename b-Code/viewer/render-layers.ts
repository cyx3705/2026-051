import {DEFAULT_TERRAIN_LAYERS,historicalLayerSettings,type Camera,type FrameConfig,type MapState} from '../src/engine-types.js';
import {type GlobeCamera,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {apiFetch,NomosCities,regionReference,regionTime,SolarGaze,type CountryFillGPU,type NomosGPU,type NomosLineFields,type RegionReferenceFrame} from '../src/viewer-runtime.js';
import {calendarYear,historicalBoundaryAt,type HistoricalTimeline} from '../contracts/project.js';
import {createHistoricalBorderRenderer,territoryBounds} from './borders.js';
import {createHistoricalRegionLayer} from './region-layer.js';
import {sharedAdministrativeEdges} from '../../../2026-052-NomosCore/b-code-图引擎/src/administrative-edges.js';
import {normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {drawPolities,polityShape} from '../../../2026-052-NomosCore/b-code-图引擎/src/polity-labels.js';
import {applyFrameBlend,applyMapFilter} from '../../../2026-052-NomosCore/b-code-图引擎/src/map-compositor.js';
import {defaultBlend} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/field-blend.js';
import {mapAppearance} from '../contracts/map-appearance.js';

export interface HistoricalShot {
 camera:Camera;
 globe:GlobeCamera;
}

export interface HistoricalLayers{
 terrain:OffscreenCanvas;
 relief?:OffscreenCanvas;
 globeFrame?:GlobeFrame;
 drawTerritories(ctx:CanvasRenderingContext2D,timeline:HistoricalTimeline,date:string):Promise<void>;
 drawNames(ctx:CanvasRenderingContext2D,date:string):void;
 finishMap(ctx:CanvasRenderingContext2D):void;
 drawLines(ctx:CanvasRenderingContext2D,date:string):Promise<void>;
 drawReferenceBorders(ctx:CanvasRenderingContext2D):void;
 drawCities(ctx:CanvasRenderingContext2D,date:string):Promise<void>;
 dispose?():void;
}

interface HistoricalLayerInputs {
 state:MapState;
 gpu:InstanceType<typeof NomosGPU>;
 renderbufferLimit:number;
 getLines():Pick<InstanceType<typeof NomosLineFields>,'canvas'|'referenceFrame'|'prepareLineTiles'|'prepareBorderFrame'|'draw'>;
}

export const historicalBaseView={layer:'background',projection:'globe',datedFrame:true,borders:true,regionFill:true,
 cities:true,waterOverlay:false,regionTimeline:false,trafficOverlay:false,...DEFAULT_TERRAIN_LAYERS,
 economyOverlay:false,grid:false,roi:false} as const;

function snapshotLayer(canvas:HTMLCanvasElement|OffscreenCanvas){
 const snapshot=new OffscreenCanvas(canvas.width,canvas.height);
 snapshot.getContext('2d')!.drawImage(canvas,0,0);
 return snapshot;
}

export async function prepareHistoricalLayers({camera:shot,globe:shotGlobe}:HistoricalShot,config:FrameConfig,
 timeline:HistoricalTimeline,{state,gpu,renderbufferLimit,getLines}:HistoricalLayerInputs):Promise<HistoricalLayers>{
 const {width,height}=config;
 const appearance=mapAppearance(config);
 const frame:MapState={...state,...historicalBaseView,...historicalLayerSettings(config),...appearance,
  blend:{...defaultBlend,...state.blend,...appearance.blend},width,height,displayQuality:normalizeDisplayQuality(config.displayQuality??state.displayQuality),
  globe:shotGlobe,globeLighting:config.globeLighting??state.globeLighting,globeAtmosphere:config.globeAtmosphere??state.globeAtmosphere,
  sunLon:config.sunLon??state.sunLon,contourDetail:config.contourDetail??state.contourDetail,phaseShift:config.phaseShift??state.phaseShift,
  terrainFractal:config.terrainFractal??state.terrainFractal,terrainSuperResolution:config.terrainSuperResolution??state.terrainSuperResolution,
  bendStrength:config.range??state.bendStrength,bendScale:config.bendScale??state.bendScale,fractalIntensity:config.intensity??state.fractalIntensity,
  sourceStrength:config.sourceStrength??state.sourceStrength,crossSamples:config.crossSamples??state.crossSamples,
  boundaryYear:config.boundaryYear??state.boundaryYear,boundaryScale:config.boundaryScale??state.boundaryScale,
  administrativeLabels:true,
  // Only the viewport export rescales an existing camera to the video height.
  administrativeLabelScale:timeline.terrainPrediction&&config.camera&&Number.isFinite(config.administrativeLabelScale)&&
   config.administrativeLabelScale!>0?config.administrativeLabelScale:undefined,
  exportMode:true,deterministicFields:true};
 const gains=applyFrameBlend(frame);
 const scale=Math.min(1,renderbufferLimit/width,renderbufferLimit/height);
 const renderWidth=Math.max(1,Math.round(width*scale)),renderHeight=Math.max(1,Math.round(height*scale));
 if(gpu.canvas.width!==renderWidth)gpu.canvas.width=renderWidth;
 if(gpu.canvas.height!==renderHeight)gpu.canvas.height=renderHeight;
 await gpu.refresh(shot,frame);
 await gpu.prepareFieldFrame(shot,frame);
 if(!gpu.globalReady||gpu.error||gpu.gl.isContextLost())throw Error(gpu.error||'全球地形数据尚未就绪');
 const globeFrame=shotGlobe.frame(width,height,frame.globeLighting,frame.sunLon);
 new SolarGaze().update(globeFrame,0);
 frame.globeFrame=globeFrame;
 gpu.draw(shot,frame);
 const terrain=snapshotLayer(gpu.canvas);
 const relief=gpu.hasReliefOverlay&&gpu.reliefCanvas?snapshotLayer(gpu.reliefCanvas):undefined;
 let linework:OffscreenCanvas|undefined;
 let referenceFrame:RegionReferenceFrame|undefined;
 const lines=frame.borders||frame.regionFill||frame.waterOverlay||frame.trafficOverlay||frame.dividesOverlay?getLines():undefined;
 if(lines){
  if(lines.canvas.width!==renderWidth)lines.canvas.width=renderWidth;
  if(lines.canvas.height!==renderHeight)lines.canvas.height=renderHeight;
  await lines.prepareLineTiles(shot,frame,globeFrame);
 }
 const labels=new OffscreenCanvas(width,height),labelCtx=labels.getContext('2d')!;
 const exportCities=new NomosCities(()=>{},()=>{});
 const citySurface=frame.cities?exportCities.prewarmSurface():undefined;
 const borders=createHistoricalBorderRenderer();
 const regions=timeline.regionCountry?createHistoricalRegionLayer(apiFetch):undefined;
 const cityFrame={...frame,globeFrame,liveComposite:false};
 let renderedYear:number|undefined;
 let renderedLineKey:string|undefined;
 let countyEdges:ReturnType<typeof sharedAdministrativeEdges>|undefined;
 let renderedCountyEdges:typeof countyEdges;
 let customEdges:typeof countyEdges;
 let customNames:{countries:ReturnType<typeof polityShape>[]} | undefined;
 let previousPeriod:false|ReturnType<typeof historicalBoundaryAt>;
 let countries:CountryFillGPU|undefined;
 async function prepareLines(date:string,paintReference:boolean){
  if(!lines)return;
  const lineFrame:MapState={...frame,regionYear:calendarYear(date),regionBorderOverlay:paintReference};
  if(countyEdges)lineFrame.regionPalette={...frame.regionPalette,countyEdges};
  const lineKey=frame.borders||frame.regionFill?`${regionTime(lineFrame).year}:${regionReference(lineFrame)}:${paintReference}`:'';
  if(linework&&renderedLineKey===lineKey&&renderedCountyEdges===countyEdges)return;
  await lines.prepareBorderFrame(shot,lineFrame,globeFrame);
  lines.draw(shot,lineFrame);
  linework=snapshotLayer(lines.canvas);
  referenceFrame=paintReference&&lines.referenceFrame?{...lines.referenceFrame,canvas:snapshotLayer(lines.referenceFrame.canvas)}:undefined;
  renderedLineKey=lineKey;
  renderedCountyEdges=countyEdges;
 }
 return {
  terrain,relief,globeFrame,
  dispose(){regions?.dispose();exportCities.dispose();},
  finishMap(ctx){applyMapFilter(ctx,frame);},
  drawNames(ctx,date){
   const snapshot=frame.regionFill?regions?.labelSnapshot(date)??customNames:undefined;
   drawPolities(ctx,shot,{...frame,regionYear:calendarYear(date)},globeFrame,snapshot,gains.regionFill);
  },
  async drawTerritories(ctx,project,date){
   countries=undefined;
   if(!frame.regionFill)return;
   await regions?.load(date);
   const view={...frame,regionYear:calendarYear(date)};
   const period=!regions&&historicalBoundaryAt(project,date);
   if(period!==previousPeriod){
    previousPeriod=period;
    customNames=period?{countries:period.territories.map(t=>polityShape(t.id,t.rings))}:undefined;
    customEdges=period?sharedAdministrativeEdges(period.territories.map(t=>({...t,bounds:territoryBounds(t)}))):undefined;
   }
   countyEdges=regions?.countyEdges(date)??customEdges;
   const hasCountries=regions?regions.hasCountries(date):!!historicalBoundaryAt(project,date)?.territories.length;
   const paintReference=hasCountries;
   await prepareLines(date,paintReference);
   const borderFrame={...view,regionBorderOverlay:paintReference,regionReferenceFrame:referenceFrame};
   if(!regions){
    countries=await borders(ctx,shot,borderFrame,project,date);
    return;
   }
   countries=regions.draw(ctx,shot,borderFrame,date);
  },
  async drawLines(ctx,date){
   await prepareLines(date,!!countries?.referenceOverlay);
   if(linework)ctx.drawImage(linework,0,0,width,height);
  },
  drawReferenceBorders(ctx){
   const reference=countries?.referenceOverlay;
   if(reference)ctx.drawImage(reference,0,0,width,height);
  },
  async drawCities(ctx,date){
   if(!frame.cities)return;
   const year=calendarYear(date);
   if(year!==renderedYear){
    await exportCities.setHistoricalYear(year);
    await Promise.all([exportCities.prepareMinorFrame(shot,cityFrame,globeFrame,true),citySurface]);
    labelCtx.clearRect(0,0,width,height);
    exportCities.draw(labelCtx,shot,cityFrame);
    renderedYear=year;
   }
   ctx.save();
   ctx.globalAlpha*=gains.cities;
   ctx.drawImage(labels,0,0);
   ctx.restore();
  },
 };
}
