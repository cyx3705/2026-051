import {journeyAt,journeyTime,type JourneyFrame} from '../contracts/journey.js';
import {createInsetLibrary,drawInset,type PreparedInset} from './inset.js';
import {historyInset,insetLookahead} from './history-insets.js';
import {drawJourney} from './history-caption.js';
import {prepareSidebar,projectSidebar} from './sidebar-assets.js';
import {mountSidebar,restoreSidebar} from './sidebar-editor.js';
import {mountHistoryMusic} from './history-music.js';
import type {FrameConfig,VideoRenderAPI,ViewSettings} from '../src/engine-types.js';
import {DEG,GlobeCamera,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX, normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {createSettledHud,hudGroundScale} from '../src/viewer-runtime.js';
import type {MapFieldStyle} from '../../../2026-052-NomosCore/b-code-宿主/contracts/mode-plugin.js';
import {loadHistoryFootprints,loadLandLayer} from './north-america.js';
import {meterShot} from '../contracts/film-lighting.js';
import {landViews,type LandView,calendarDayMs,historicalDateAt,historicalEventsAt,parseHistoricalProject,westwardPolityId,westwardProjectEndpoint,type HistoricalTimeline} from '../contracts/project.js';
import {createHistoricalEventLayer} from './events.js';
import type {NomosMap,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {createHistoricalBorderRenderer} from './borders.js';
import {historicalFrameView,historicalFilmLighting,extendArcticWater,type HistoricalShot} from './render-layers.js';
export {createHistoricalEventLayer} from './events.js';
export {createHistoricalBorderRenderer} from './borders.js';
export {createHistoricalRegionLayer} from './region-layer.js';
export {createMapHistoricalEvents} from './map-events.js';

const draftLabel='历史疆界待接入';

export function frameHistoricalMap(timeline:HistoricalTimeline,width:number,height:number,view?:FrameConfig['camera']):HistoricalShot{
 const [west,south,east,north]=timeline.viewBounds;
 const min=lonLatToMercator(west*DEG,south*DEG),max=lonLatToMercator(east*DEG,north*DEG);
 const camera=timeline.shots?{...timeline.shots[0].camera}:timeline.terrainPrediction&&view?{...view}:
  {x:(min.x+max.x)/2,y:(min.y+max.y)/2,scale:Math.max((max.x-min.x)/width,(max.y-min.y)/height)*1.12};
 const globe=new GlobeCamera();
 globe.syncFromMercator(camera);
 globe.pitch=0;
 globe.bearing=0;
 globe.syncToMercator(camera);
 return {camera,globe};
}

declare const NOMOS_MAPLAB_LOGO:string;
export function createHistoricalRenderer(map:NomosMap,signal:AbortSignal,style:MapFieldStyle):VideoRenderAPI{
 const logo=new Image();
 logo.src=NOMOS_MAPLAB_LOGO;
 const hud=document.createElement('canvas'),paintHud=createSettledHud(hud,logo);
 const borders=createHistoricalBorderRenderer(),events=createHistoricalEventLayer();
 let loaded:{timeline:HistoricalTimeline;view:MapViewSettings;config:FrameConfig;shot:HistoricalShot;
  land?:Awaited<ReturnType<typeof loadLandLayer>>}|undefined;
 const inserts=createInsetLibrary(signal);
 let lookahead:ReturnType<typeof insetLookahead>|undefined;
 let picture:PreparedInset|undefined;
 let cue:JourneyFrame|undefined;
 const restore=map.prepareFrame(frame=>{
  if(!loaded)return;
  const {timeline,land,config}=loaded;
  if(frame.globeFrame)meterShot(frame.globeFrame);
  if(cue)frame.customEventCaptions=true;
  land?.flash?.(frame,timeline,cue);
  if(!timeline.regionCountry&&timeline.boundaries?.length)frame.externalTerritories=true;
  if(!timeline.shots&&timeline.terrainPrediction&&config.camera&&config.administrativeLabelScale)
   frame.administrativeLabelScale=config.administrativeLabelScale;
 });
 const territories=map.registerLayer('territories',async f=>{
  if(!loaded)return;
  if(f.globeFrame)extendArcticWater(f.ctx.canvas,f.globe,f.globeFrame);
  const {timeline}=loaded;
  if(!timeline.regionCountry&&timeline.boundaries?.length&&f.state.regionFill)
   await borders(f.ctx,f.camera,f.state,timeline,f.state.historyDate!);
 });
 const departure=map.registerLayer('territoryEffects',f=>{
  loaded?.land?.departure?.(f,loaded.timeline,cue);
 });
 const annotations=map.registerLayer('annotations',f=>{
  if(!loaded)return;
  const {timeline,land,config}=loaded,date=f.state.historyDate!;
  if(f.state.regionFill&&land)
   land.draw(f.ctx,f,f.width,f.height,date,timeline.landView??'off',undefined,!cue,cue);
  const hudRect=paintHud(f.width,f.camera,0,hudGroundScale(f.camera.scale,f.globe.lat),date);
  if(picture)drawInset(f.ctx,picture,f.width,f.height,{hud:hudRect});
  if(!timeline.regionCountry&&f.state.eventsOverlay&&timeline.events?.length)
   events.draw(f.ctx,historicalEventsAt(timeline,date),f.camera,f.globe,f.globeFrame,f.width,f.height,config.situationStyle);
  if(cue&&f.globeFrame)
   drawJourney(f.ctx,timeline,cue,f.globe,f.globeFrame,f.width,f.height,!!f.state.eventsOverlay,!!f.state.regionFill,style.legend);
 });
 return {
  async loadVideoProject(input,config){
   loaded=undefined;cue=undefined;picture=undefined;
   const {payload:timeline}=parseHistoricalProject(input);
   if(timeline.direction&&!timeline.shots)throw Error('请通过历史地图宿主加载已编排的镜头表');
   const {eventImages,historySidebar,exportFrames,...mapConfig}=config;
   timeline.sidebar=await prepareSidebar(historySidebar??projectSidebar(timeline));
   const view=historicalFrameView(mapConfig);
   const requested=(config as FrameConfig&{landView?:LandView}).landView;
   if(timeline.regionCountry===westwardPolityId)
    timeline.landView=requested&&landViews.includes(requested)?requested:timeline.landView??'changes';
   const westward=timeline.regionCountry===westwardPolityId;
   const home=timeline.direction?.home??(westward?'USA':undefined);
   const footprints=home?loadHistoryFootprints(signal):undefined;
   const showLand=westward&&timeline.landView!=='off'&&(view.layers?.regionFill??map.renderer.state.regionFill);
   const shot=frameHistoricalMap(timeline,config.width,config.height,config.camera);
   const [areas,land]=await Promise.all([footprints,showLand?loadLandLayer(signal,style,footprints):undefined,
    document.fonts.ready,logo.decode()]);
   const lighting=historicalFilmLighting(timeline,shot.camera,home?areas?.[home]:undefined);
   lookahead=exportFrames&&timeline.shots?insetLookahead(timeline.shots,exportFrames,timeline.fps,
    timeline.landView??'off',eventImages,view.layers?.regionFill??map.renderer.state.regionFill):undefined;
   loaded={timeline,view:{...view,...lighting},config,shot,land};
  },
  async renderAt(time){
   if(!loaded)throw Error('历史地图项目尚未加载');
   const {timeline,view,config,shot}=loaded;
   const {width,height}=config;
   const upcoming=lookahead?.(Math.round(time*timeline.fps));
   if(upcoming)void inserts.prepare(upcoming,height,view).catch(()=>{});
   cue=journeyAt(timeline,time);
   const date=cue?.date??historicalDateAt(timeline,time);
   if(map.renderer.state.historyDate!==date)await map.seekHistoryDate(date,signal);
   const item=historyInset(cue?.shot,timeline.landView??'off',config.eventImages,
    view.layers?.regionFill??map.renderer.state.regionFill);
   picture=item?await inserts.prepare(item,height,view):undefined;
   const camera=cue?.camera??shot.camera;
   const surface=await map.renderFrame({...view,width,height,camera});
   const ctx=surface.getContext('2d')!;
   ctx.drawImage(hud,0,0);
   if(cue)return;
   const size=Math.max(10,Math.round(width/45)),pad=Math.max(6,Math.round(width/50));
   ctx.font=`${size}px Georgia, serif`;
   const footer=timeline.regionCountry||timeline.boundaries?.length?timeline.title:`${timeline.title} · 流程样片 · ${draftLabel}`;
   const y=height-pad-size*2;
   ctx.fillStyle='#f2ead8';
   ctx.fillRect(pad,y,ctx.measureText(footer).width+pad,size*2);
   ctx.fillStyle='#252821';ctx.textBaseline='middle';
   ctx.fillText(footer,pad*1.5,y+size);
  },
  dispose(){inserts.clear();restore();territories();departure();annotations();events.dispose();loaded=undefined;document.getElementById('renderSurface')?.remove();},
 };
}

function mountHistoricalTimeline(panel:HTMLElement,options:{
 project:ReturnType<typeof parseHistoricalProject>;
 originalSidebar?:HistoricalTimeline['sidebar'];
 currentDate():string;
 dateChanged(date:string,playback?:boolean,cue?:JourneyFrame):void;
 pauseMapTimeline():void;
 exportView():MapViewSettings & {landView?:LandView;administrativeLabelScale?:number};
 currentCamera?(resolution:[number,number]):ViewSettings['camera'];
 fetch(path:string,init?:RequestInit):Promise<Response>;
}){
 const title=panel.querySelector<HTMLElement>('[data-history-title]')!,range=panel.querySelector<HTMLInputElement>('[data-history-seek]')!;
 const play=panel.querySelector<HTMLButtonElement>('[data-history-play]')!,exportButton=panel.querySelector<HTMLButtonElement>('[data-history-export]')!;
 const status=panel.querySelector<HTMLElement>('[data-history-task-status]')!;
 const {duration,startDate,endDate}=options.project.payload;
 const controller=new AbortController();
 let time=0,started:number|undefined,frame=0;
 function seek(value:number,publish=true,playback=false){
  time=Math.min(duration,Math.max(0,value));
  range.value=String(time);
  const date=historicalDateAt(options.project.payload,time);
  range.setAttribute('aria-valuetext',date);
  if(publish)options.dateChanged(date,playback,journeyAt(options.project.payload,time));
 }
 const music=mountHistoryMusic(panel,controller.signal,pause);
 function pause(){cancelAnimationFrame(frame);frame=0;started=undefined;play.textContent='播放';music.pause();}
 mountSidebar(panel,options.project.payload,options.originalSidebar,controller.signal,
  ()=>{options.pauseMapTimeline();pause();},()=>time,seek);
 function syncDate(date:string){
  pause();
  if(options.project.payload.shots){seek(journeyTime(options.project.payload,date),false);return;}
  const start=Date.parse(startDate),end=Date.parse(endDate);
  if(date<=startDate){seek(0,false);return;}
  if(date>=endDate){seek(duration,false);return;}
  // Seek to the middle of the target day so the date calculation floors to that day.
  seek((Date.parse(date)-start+calendarDayMs/2)/(end-start)*(duration-1),false);
 }
 function tick(now:number){
  started??=now-time*1000;
  seek((now-started)/1000,true,true);
  if(time>=duration)pause();else frame=requestAnimationFrame(tick);
 }
 play.onclick=()=>{
  if(frame){pause();return;}
  options.pauseMapTimeline();
  if(time>=duration)seek(0);
  music.play(time);
  play.textContent='暂停';frame=requestAnimationFrame(tick);
 };
 range.oninput=()=>{options.pauseMapTimeline();pause();seek(Number(range.value));};
 const clips=panel.querySelector<HTMLElement>('[data-clip-control]')!;
 const event=panel.querySelector<HTMLSelectElement>('[data-clip-event]')!;
 const seconds=panel.querySelector<HTMLInputElement>('[data-clip-seconds]')!;
 const clipButton=panel.querySelector<HTMLButtonElement>('[data-clip-export]')!;
 const shots=options.project.payload.shots;
 clips.hidden=!shots;
 if(shots){
  const lookup=new Map(options.project.payload.events?.map(e=>[e.id,e]));
  event.replaceChildren(...shots.filter(s=>s.phase==='read').map(s=>new Option(s.date+' '+(s.heading||lookup.get(s.ids[0])?.title||''),s.ids[0])));
  if(lookup.has('westward-treaty-greenville'))event.value='westward-treaty-greenville';
 }
 exportButton.onclick=()=>submit();
 clipButton.onclick=()=>{if(seconds.reportValidity()&&event.value)void submit({eventId:event.value,seconds:seconds.valueAsNumber});};
 async function submit(slice?:{eventId:string;seconds:number}){
  pause();
  exportButton.disabled=true;status.textContent='正在提交导出…';
  try{
   // Forward the saved snapshot with the other view overrides. A host may
   // recompile the shots and replace the author's project at export time.
   const {sidebar,...payload}=options.project.payload;
   const view={...options.exportView(),historySidebar:sidebar};
   clipButton.disabled=true;
   if(options.project.payload.terrainPrediction&&!options.project.payload.shots)view.camera=options.currentCamera?.(options.project.payload.resolution);
   const response=await options.fetch(westwardProjectEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({project:{...options.project,payload},view,slice,musicClipId:music.clipId()}),signal:controller.signal});
   if(!response.ok)throw Error((await response.json()).error||'无法提交导出');
   const reader=response.body!.pipeThrough(new TextDecoderStream()).getReader();
   let pending='';
   for(;;){
    const {done,value}=await reader.read();
    if(done)throw Error('导出连接中断');
    const lines=(pending+value).split('\n');pending=lines.pop()!;
    for(const line of lines){
     const row=JSON.parse(line);
     if(row.error)throw Error(row.error);
     if(row.output){status.textContent='视频已导出至 '+row.output;exportButton.disabled=false;return;}
     status.textContent='导出中 '+Math.round(row.progress*100)+'%';
    }
   }
  }catch(error){if(!controller.signal.aborted)status.textContent=(error as Error).message;}
  finally{clipButton.disabled=exportButton.disabled=false;}
 }
 title.textContent=options.project.payload.title;
 panel.querySelector<HTMLElement>('[data-history-range]')!.textContent=`${startDate} — ${endDate} · ${Math.floor(duration/60)} 分 ${Math.floor(duration%60)} 秒`;
 status.textContent='';clipButton.disabled=exportButton.disabled=false;range.max=String(duration);syncDate(options.currentDate());
 return {syncDate,seek,pause,dispose(){pause();controller.abort();play.onclick=null;range.oninput=null;clipButton.onclick=exportButton.onclick=null;}};
}

type HistoricalViewControls=Pick<Required<ViewSettings>,'globeLighting'|'sunLon'|'displayQuality'>;

function timeFromSunLongitude(longitude:number){
 const minutes=(Math.round(720-longitude*4)+1440)%1440;
 return [Math.floor(minutes/60),minutes%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function mountHistoricalEditor(panel:HTMLElement,options:{
 initialView:HistoricalViewControls;
 fetch(path:string,init?:RequestInit):Promise<Response>;
 currentDate():string;
 dateChanged(date:string,playback?:boolean,cue?:JourneyFrame):void;
 pauseMapTimeline():void;
 viewChanged(view:Partial<HistoricalViewControls>):void;
 projectChanged?(project?:HistoricalTimeline):void;
 currentCamera?(resolution:[number,number]):ViewSettings['camera'];
 exportView():MapViewSettings & {landView?:LandView;administrativeLabelScale?:number};
 exit():void;
}){
 const countries=panel.querySelector<HTMLSelectElement>('[data-history-country]')!;
 const lighting=panel.querySelector<HTMLSelectElement>('[data-history-lighting]')!;
 const time=panel.querySelector<HTMLInputElement>('[data-history-time]')!;
 const quality=panel.querySelector<HTMLInputElement>('[data-history-quality]')!;
 const status=panel.querySelector<HTMLElement>('[data-history-country-status]')!;
 const timeline=panel.querySelector<HTMLElement>('[data-history-timeline]')!;
 const close=panel.querySelector<HTMLButtonElement>('[data-history-close]')!;
 let selected:{id:string;name:string}|undefined;
 let request:AbortController|undefined,controls:ReturnType<typeof mountHistoricalTimeline>|undefined;
 const view={...options.initialView};
 lighting.value=view.globeLighting;
 time.value=timeFromSunLongitude(view.sunLon);
 time.disabled=view.globeLighting!=='solar';
 quality.min=String(DISPLAY_QUALITY_MIN);
 quality.max=String(DISPLAY_QUALITY_MAX);
 quality.value=String(view.displayQuality);
 countries.replaceChildren(new Option('选择项目国家',''));
 countries.disabled=true;
 status.textContent='正在加载该年疆域…';
 timeline.hidden=true;
 function publishView(){
  time.disabled=view.globeLighting!=='solar';
  options.viewChanged({globeLighting:view.globeLighting,sunLon:view.sunLon});
 }
 lighting.onchange=()=>{view.globeLighting=lighting.value==='solar'?'solar':'studio';publishView();};
 time.oninput=()=>{
  if(!time.value)return;
  const [hour,minute]=time.value.split(':').map(Number);
  view.sunLon=180-(hour*60+minute)/4;
  publishView();
 };
 quality.oninput=()=>options.viewChanged({displayQuality:normalizeDisplayQuality(Number(quality.value))});
 close.onclick=options.exit;

 async function selectCountry(id:string){
  if(id===(selected?.id??''))return;
  const choice=[...countries.options].find(option=>option.value===id);
  if(!choice&&id!==westwardPolityId)return;
  if(!choice)countries.add(new Option('美国',id));
  selected=id?{id,name:choice?.text??'美国'}:undefined;
  countries.value=id;
  options.pauseMapTimeline();
  request?.abort();controls?.dispose();controls=undefined;
  options.projectChanged?.();
  timeline.hidden=true;
  if(!selected){status.textContent='左键点选要录制的国家。';return;}
  if(id!==westwardPolityId){status.textContent='已选中该国。此国家暂无制作项目。';return;}
  const controller=new AbortController();request=controller;
  status.textContent='正在查询发展历程…';
  try{
   const response=await options.fetch(westwardProjectEndpoint,{signal:controller.signal});
   if(!response.ok)throw Error('无法读取该国的发展历程。');
   const raw=await response.json();
   if(controller.signal.aborted)return;
   const project=parseHistoricalProject(raw);
   project.payload.regionCountry=id;
   project.payload.sidebar=await prepareSidebar(projectSidebar(project.payload));
   const originalSidebar=project.payload.sidebar;
   const warning=await restoreSidebar(project.payload);
   if(controller.signal.aborted)return;
   controls=mountHistoricalTimeline(timeline,{...options,project,originalSidebar});
   options.projectChanged?.(project.payload);
   status.textContent=warning??'';timeline.hidden=false;
  }catch(error){if(!controller.signal.aborted)status.textContent=(error as Error).message;}
 }
 countries.onchange=()=>void selectCountry(countries.value);
 return {
  selectCountry,
  setCountries(entries:{id:string;name:string}[]){
   const items=[...entries];
   if(selected&&!items.some(item=>item.id===selected!.id))items.push(selected);
   items.sort((a,b)=>a.name.localeCompare(b.name));
   countries.replaceChildren(new Option('选择项目国家',''),...items.map(({id,name})=>new Option(name,id)));
   countries.value=selected?.id??'';
   countries.disabled=false;
   if(!selected)status.textContent='左键点选要录制的国家。';
  },
  reportRegionError(error:Error){status.textContent=error.message;},
  syncDate(date:string){controls?.syncDate(date);},
  seek(time:number){controls?.pause();controls?.seek(time);},
  syncDetailQuality(value:number){quality.value=String(normalizeDisplayQuality(value));},
  pauseTimeline(){controls?.pause();},
  dispose(){request?.abort();controls?.dispose();countries.onchange=null;lighting.onchange=null;time.oninput=null;quality.oninput=null;close.onclick=null;},
 };
}
