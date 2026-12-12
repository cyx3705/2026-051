import {mountPanel,type NomosModeContext} from './mode.js';
import html from '../modes/country-photo/panel.html';
import {mountCountryPhoto} from './country-photo.js';
import {photoMap} from './photo-map.js';
import type {PhotoEdit} from '../contracts/country-photo.js';
import type {FrameConfig,Bounds,Camera,MapState} from '../src/engine-types.js';
import {administrativeLinework,appendCountyEdges,borderQuery,borderView,regionClosurePrecision,regionLineCoverage,regionLinePrecision,regionTime,regionWindowMatches,requestRegions} from '../../../2026-052-NomosCore/b-code-图引擎/src/region-window.js';
import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX, normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import { GlobeCamera, GlobeEyeAdaptation, SolarGaze, MERCATOR_WORLD_WIDTH, EARTH_R, DEG, RAD, clamp, wrapLon, mercatorToLonLat, lonLatToMercator, type GlobeFrame } from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export async function mount(ctx:NomosModeContext){
 const {map,hostControls,signal}=ctx;
 const {state,camera,globe}=map.renderer;
 const original=map.getView();
 if(state.exportMode){
  hostControls.registerRenderApi({
   async renderAt(_time:number,frame:FrameConfig&{photoEdits?:PhotoEdit[];photoDate?:string}){
    state.countryPaintMap=photoMap(frame.photoEdits);
    return map.renderFrame({...frame,historyDate:frame.photoDate??null,globePitch:0,
     layers:{height:true,landscape:true,borders:true,regionFill:true,water:true,cities:true}});
   }
  });
  return {unmount(){}};
 }
 const {panel,request,pick}=mountPanel(ctx,html);
 const historicalMapYear=(s=state)=>s.regionTimeline?s.regionYear:null;
 const photoButton=document.createElement('button');
 let photoMode:ReturnType<typeof mountCountryPhoto>;
 async function snapshot(){
  const {countries,aliases}=await map.renderer.countries();
  return state.historyDate?{date:state.historyDate,countries:countries.map(({id,name})=>({id,name:aliases?.[id]||name||id}))}:{};
 }
 function draw(){
  map.setView({highlightCountry:photoMode?.selected??null,highlightColor:[171,146,91]});
  map.setCountryPaintMap(photoMap(photoMode?.edits));
 }
 type PhotoLineWindow={coverage:ReturnType<typeof regionLineCoverage>;data:Awaited<ReturnType<typeof requestRegions>>};
 const photoLineWindows=new Map<string,PhotoLineWindow>();
 let warmingPhotoWindow:{coverage:PhotoLineWindow['coverage'];window:Promise<PhotoLineWindow>}|undefined;
 function coversPhotoWindow(outer:PhotoLineWindow['coverage'],inner:PhotoLineWindow['coverage']){
  if(outer.year!==inner.year||outer.modernEdges!==inner.modernEdges||outer.scale!==inner.scale||outer.detail!==inner.detail||outer.quality!==inner.quality)return false;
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
  if(level===2&&historicalMapYear(viewState)!==null){
   query.delete('perimeterDetail');
   query.set('minLevel','1');
  }
  return query;
 }
 async function loadPhotoLineWindow(query:URLSearchParams,signal:AbortSignal){
  const key=query.toString(),coverage=regionLineCoverage(query);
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
  const coverage=regionLineCoverage(query);
  if(cachedPhotoWindow(coverage))return;
  const window=loadPhotoLineWindow(query,AbortSignal.timeout(10_000));
  warmingPhotoWindow={coverage,window};
  void window.catch(()=>{}).finally(()=>{warmingPhotoWindow=undefined;});
 };
 const photoLineBounds=(x:number,y:number,radius:number):Bounds=>{
  const projected=radius/Math.max(.25,Math.cos(mercatorToLonLat(x,y).lat));
  return [x-projected,y-projected,x+projected,y+projected];
 };

 photoMode=mountCountryPhoto(photoButton,panel,request,async()=>{
  if(!state.borders)map.setView({layers:{borders:true}});
  return snapshot();
 },draw,async([x,y],level)=>{
  const bounds=photoLineBounds(x,y,level===1?240_000:75_000);
  const historical=historicalMapYear()!==null;
  const displayed=await map.renderer.lines?.administrativeLinework(level,bounds,level===1||!historical);
  const edges=map.renderer.countyEdges();
  if(displayed&&edges){
   displayed.datedCounty=[];
   appendCountyEdges(displayed.datedCounty,edges,bounds);
  }
  return displayed;
 },
 async([x,y],level,radius,source,signal)=>{
  const view={...mercatorToLonLat(x,y),radius:radius/EARTH_R};
  const frame=state.projection==='globe'?globe.frame(state.width,state.height,state.globeLighting,state.sunLon):null;
  const query=photoLineQuery(camera,state,frame,view,level,source);
  const coverage=regionLineCoverage(query);
  let window=cachedPhotoWindow(coverage);
  if(!window&&warmingPhotoWindow&&coversPhotoWindow(warmingPhotoWindow.coverage,coverage)){
   window=await warmingPhotoWindow.window.catch(()=>undefined);
  }
  signal.throwIfAborted();
  window??=await loadPhotoLineWindow(query,signal);
  return administrativeLinework(window.data,window.coverage,level,photoLineBounds(x,y,radius),
   map.renderer.countyEdges(),window.coverage.modernEdges);
 },()=>normalizeDisplayQuality(state.displayQuality));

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
 let date=state.historyDate;
 const remove=map.prepareFrame(frame=>{
  if(date!==state.historyDate){
   date=state.historyDate;
   void snapshot().then(value=>{if(!signal.aborted)photoMode.updateSnapshot(value);});
  }
  if(photoMode.selected&&!frame.regionInteracting)preparePhotoLineWindow(camera,frame,frame.globeFrame);
 });
 await photoMode.open();
 return {unmount(){remove();click();menu();photoMode.close();map.setCountryPaintMap();
  map.setView({highlightCountry:original.highlightCountry,highlightColor:original.highlightColor,layers:{borders:original.layers?.borders}});}};
}
