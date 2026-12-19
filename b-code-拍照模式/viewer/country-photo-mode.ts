import {mountPanel,type NomosModeContext} from '../../b-code-共享组件/media/viewer/mode.js';
import html from './panel.html';
import {mountCountryPhoto} from './country-photo.js';
import {viewportPng} from './photo-viewport.js';
import {renderPhotoCanvas} from './photo-canvas.js';
import type {PhotoPlan} from '../src/photo-plan.js';
import {photoBoxTool} from './photo-box-tool.js';
import {photoMap} from './photo-map.js';
import {loadPhotoCities,applyPhotoCities} from './photo-capitals.js';
import {photoSelectionEndpoint,photoSnapshotDate,type PhotoEdit} from '../contracts/country-photo.js';
import type {FrameConfig,Bounds,Camera,MapState} from '../../b-code-共享组件/media/src/engine-types.js';
import {administrativeLinework,borderQuery,borderView,regionClosurePrecision,regionLineCoverage,regionLinePrecision,requestRegions} from '../../../2026-052-NomosCore/b-code-图引擎/src/region-window.js';
import {normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {GlobeEyeAdaptation,SolarGaze,EARTH_R,RAD,wrapLon,mercatorToLonLat,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export async function mount(ctx:NomosModeContext){
 const {map,hostControls,signal}=ctx;
 const {state,camera,globe}=map.renderer;
 const original=map.getView();
 if(state.exportMode){
  if(new URLSearchParams(location.search).has('video')){
   const {photoFilmRenderer}=await import('./photo-video.js');
   hostControls.registerRenderApi(photoFilmRenderer(map,signal,ctx.apiBase));
   return {unmount(){}};
  }
  let cache:Awaited<ReturnType<typeof loadPhotoCities>>|undefined;
  let cachedDate:string|undefined;
  // Meter the complete view once per still, even when the GPU renders it in strips.
  const removeMeter=map.prepareFrame(state=>{
   const tile=state.globeFrame;
   if(!tile||tile.lightingMode!==1)return;
   const full=state.stillFieldView?.frame??tile;
   new GlobeEyeAdaptation().update(full,0);
   const gaze=new SolarGaze();
   gaze.update(full,0);
   gaze.update(full,17); // 6.5 s of adaptation at the minimum active rate of 0.4.
   const {exposure,starExposure,sunGlare,irisGain}=full;
   Object.assign(tile,{exposure,starExposure,sunGlare,irisGain});
  });
  async function renderAt(_time:number,frame:FrameConfig&{bearing?:number}){
   globe.bearing=frame.bearing??0;
   state.countryPaintMap=photoMap(frame.photoEdits,frame.customNames);
   if(!cache||cachedDate!==frame.photoDate){
    await map.seekHistoryDate(frame.photoDate??null,signal);
    cache=await loadPhotoCities(map,frame.photoDate,signal);
    cachedDate=frame.photoDate;
   }
   applyPhotoCities(map,cache,frame.photoEdits);
   const canvas=await map.renderFrame({...frame,historyDate:frame.photoDate??null,globePitch:frame.globePitch??0,
    highlightCountry:frame.highlightCountry??null,
    layers:{height:true,landscape:true,borders:true,regionFill:true,water:true,cities:true,...frame.layers}});
   const gpu=map.renderer.gpu;
   if(!gpu?.globalReady||gpu.gl.isContextLost()||gpu.error||gpu.paletteError)
    throw Error(gpu?.error||gpu?.paletteError||'WebGL 地形渲染未就绪');
   if(gpu.gl.drawingBufferWidth<frame.width||gpu.gl.drawingBufferHeight<frame.height)
    throw Error('GPU 无法按原始尺寸渲染该视野');
   return canvas;
  }
  hostControls.registerRenderApi({renderAt,renderPhoto:(plan:PhotoPlan)=>renderPhotoCanvas(plan,renderAt)});
  return {unmount:removeMeter};
 }
 const {panel,request,pick}=mountPanel(ctx,html);
 const historicalMapYear=(s=state)=>s.regionTimeline?s.regionYear:null;
 const photoButton=document.createElement('button');
 let photoMode:ReturnType<typeof mountCountryPhoto>;
 let roster:Awaited<ReturnType<typeof loadPhotoCities>>|undefined;
 let lastEdits:readonly PhotoEdit[]|undefined;
 const currentDay=()=>photoSnapshotDate(state.regionTimeline,state.historyDate);
 async function snapshot(){
  const day=currentDay();
  const [{countries,aliases},cities]=await Promise.all([map.renderer.countries(),loadPhotoCities(map,day,signal)]);
  if(!signal.aborted&&day===currentDay()){roster=cities;lastEdits=undefined;}
  return day?{date:day,countries:countries.map(({id,name})=>({id,name:aliases?.[id]||name||id}))}:{};
 }
 let updateBoxTool:(()=>void)|undefined;
 function draw(){
  updateBoxTool?.();
  if(roster&&photoMode?.active&&lastEdits!==photoMode.edits){
   applyPhotoCities(map,roster,photoMode.edits);
   lastEdits=photoMode.edits;
  }
  map.setView({highlightCountry:photoMode?.highlight?photoMode.selected??null:null,highlightColor:[171,146,91]});
  const paint=photoMap(photoMode?.edits,photoMode?.customNames);
  if(paint)paint.edgeCacheUrl=ctx.apiBase+photoSelectionEndpoint;
  map.setCountryPaintMap(paint);
 }
 const photoCoverage=(query:URLSearchParams)=>({...regionLineCoverage(query),level:query.get('closureLevel')});
 type PhotoLineWindow={coverage:ReturnType<typeof photoCoverage>;data:Awaited<ReturnType<typeof requestRegions>>};
 const photoLineWindows=new Map<string,PhotoLineWindow>();
 let warmingPhotoWindow:{coverage:PhotoLineWindow['coverage'];window:Promise<PhotoLineWindow>}|undefined;
 function coversPhotoWindow(outer:PhotoLineWindow['coverage'],inner:PhotoLineWindow['coverage']){
  if(outer.level!==inner.level||outer.year!==inner.year||outer.modernEdges!==inner.modernEdges||outer.scale!==inner.scale||outer.detail!==inner.detail||outer.quality!==inner.quality)return false;
  const offset=Math.sin((outer.lat-inner.lat)*.5)**2+
    Math.cos(outer.lat)*Math.cos(inner.lat)*Math.sin((outer.lon-inner.lon)*.5)**2;
  return 2*Math.asin(Math.sqrt(Math.min(1,offset)))+inner.radius<=outer.radius+1e-8;
 }
 function cachedPhotoWindow(coverage:PhotoLineWindow['coverage']){
  return [...photoLineWindows.values()].reverse().find(window=>coversPhotoWindow(window.coverage,coverage));
 }
 function photoLineQuery(camera:Camera,viewState:MapState,frame:GlobeFrame|null,view:ReturnType<typeof borderView>,level:1|2,
     source=regionLinePrecision(camera,viewState,frame)){
  const query=borderQuery(camera,viewState,frame,view,regionClosurePrecision(source));
  query.set('closureLevel',String(level));
  if(level===2&&historicalMapYear(viewState)!==null){
   query.delete('perimeterDetail');
   query.set('minLevel','1');
  }
  return query;
 }
 async function loadPhotoLineWindow(query:URLSearchParams,signal:AbortSignal){
  const key=query.toString(),coverage=photoCoverage(query);
  const window={coverage,data:await requestRegions(query,signal)};
  signal.throwIfAborted();
  photoLineWindows.set(key,window);
  if(photoLineWindows.size>4)photoLineWindows.delete(photoLineWindows.keys().next().value!);
  return window;
 }
 function preparePhotoLineWindow(camera:Camera,viewState:MapState,frame:GlobeFrame|null){
  const level=photoMode?.mergeLevel;
  if(warmingPhotoWindow||(level!==1&&level!==2))return;
  const origin=frame?{x:frame.camMercX,y:frame.camMercY,scale:frame.scale}:camera;
  const view=borderView(origin,viewState,frame);
  const radius=level===1?260_000:85_000;
  if(view.radius*EARTH_R>radius*.42)return;
  const query=photoLineQuery(origin,viewState,frame,{...view,radius:radius/EARTH_R+view.radius},level);
  const coverage=photoCoverage(query);
  if(cachedPhotoWindow(coverage))return;
  const window=loadPhotoLineWindow(query,AbortSignal.timeout(10_000));
  warmingPhotoWindow={coverage,window};
  void window.catch(()=>{}).finally(()=>{warmingPhotoWindow=undefined;});
 };
 const photoLineBounds=(x:number,y:number,radius:number):Bounds=>{
  const projected=radius/Math.max(.25,Math.cos(mercatorToLonLat(x,y).lat));
  return [x-projected,y-projected,x+projected,y+projected];
 };

 photoMode=mountCountryPhoto(photoButton,panel,request,()=>hostControls.whenPreferencesSaved?.(),snapshot,draw,()=>{
  // Use the active view as input. regionClosurePrecision requests original
  // vertices independently of the display LOD for every saved edit.
  const coverage=map.renderer.lines?.administrativeWindow(state)?.coverage;
  if(coverage)return {scale:coverage.scale,detail:coverage.detail,quality:coverage.quality};
  const frame=state.projection==='globe'?globe.frame(state.width,state.height,state.globeLighting,state.sunLon):null;
  return regionLinePrecision(camera,state,frame);
 },
 async([x,y],level,radius,source,signal)=>{
  const view={...mercatorToLonLat(x,y),radius:radius/EARTH_R};
  const frame=state.projection==='globe'?globe.frame(state.width,state.height,state.globeLighting,state.sunLon):null;
  const query=photoLineQuery(camera,state,frame,view,level,source);
  const coverage=photoCoverage(query);
  let window=cachedPhotoWindow(coverage);
  if(!window&&warmingPhotoWindow&&coversPhotoWindow(warmingPhotoWindow.coverage,coverage)){
   window=await warmingPhotoWindow.window.catch(()=>undefined);
  }
  signal.throwIfAborted();
  window??=await loadPhotoLineWindow(query,signal);
  // Historical shared edges are county lines. Use them for province closure
  // only in periods without the reference perimeters drawn at province tier.
  const dated=level===2||!window.coverage.modernEdges?map.renderer.countyEdges():undefined;
  return administrativeLinework(window.data,window.coverage,level,photoLineBounds(x,y,radius),
   dated,window.coverage.modernEdges);
 },()=>normalizeDisplayQuality(state.displayQuality),()=>map.getView(),async signal=>{
  const {width,height}=state;
  const png=await viewportPng({...map.getView(),width,height,bearing:globe.bearing,globePitch:globe.pitch*RAD,
   photoEdits:photoMode.edits,photoDate:photoMode.date,customNames:photoMode.customNames},signal);
  return {png,width,height};
 });

 updateBoxTool=photoBoxTool(ctx,photoMode);
 panel.querySelector<HTMLButtonElement>('[data-photo-close]')!.onclick=()=>hostControls.close();
 const click=map.on('click',async({x,y})=>{
  x=wrapLon(x/EARTH_R)*EARTH_R;
  const id=await pick(x,y);
  if(!signal.aborted)photoMode.selectCountry(photoMap(photoMode.edits)?.ownerAt?.(x,y,id)||id);
 });
 const menu=map.on('contextmenu',async({x,y})=>{
  x=wrapLon(x/EARTH_R)*EARTH_R;
  const id=photoMode.mergeLevel===0?await pick(x,y):undefined;
  if(!signal.aborted)void photoMode.pickArea([x,y],id?photoMap(photoMode.edits)?.ownerAt?.(x,y,id)||id:undefined);
 });
 let date=currentDay();
 const remove=map.prepareFrame(frame=>{
  if(date!==currentDay()){
   if(photoMode.boxPending)photoMode.cancelBox();
   date=currentDay();
   const requested=date;
   void snapshot().then(value=>{if(!signal.aborted&&requested===currentDay())photoMode.updateSnapshot(value);})
    .catch(error=>{if(!signal.aborted)console.error(error);});
  }
  if(photoMode.selected&&!frame.regionInteracting)preparePhotoLineWindow(camera,frame,frame.globeFrame);
 });
 await photoMode.open();
 return {unmount(){remove();click();menu();photoMode.close();map.setCountryPaintMap();map.renderer.cities.setCityRoster(2000,null);
  map.setView({highlightCountry:original.highlightCountry,highlightColor:original.highlightColor});}};
}
