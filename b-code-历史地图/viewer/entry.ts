import {callTool} from '../../b-code-共享组件/contracts/tool-client.js';
import {historyTools as tools,type HistoryTask} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import {beginEventFrame} from '../../b-code-共享组件/map/index.js';
import {filmPosition,filmDuration,openingFrames,openingCamera,type OpeningStage} from '../contracts/history-opening.js';
import {drawCredits,drawOpening,openingBlend} from './history-opening.js';
import {creditsFrames,type CreditsStage} from '../contracts/history-credits.js';
import {ensureRenderSurface} from '../../../2026-052-NomosCore/b-code-图引擎/src/render-surface.js';
import {westwardPlate} from '../contracts/westward-cover.js';
import {drawMapHud} from '../../b-code-共享组件/map/index.js';
import {journeyAt,journeyTime,type JourneyFrame} from '../contracts/journey.js';
import {createInsetLibrary,drawInset,type PreparedInset} from './inset.js';
import {eventIllustrations,insetLookahead,insetTrack} from './history-insets.js';
import {drawJourney} from './history-caption.js';
import {prepareSidebar,projectSidebar} from './sidebar-assets.js';
import {mountSidebar,restoreSidebar} from './sidebar-editor.js';
import {mountHistoryMusic} from './history-music.js';
import type {FrameConfig,VideoRenderAPI,ViewSettings} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,GlobeCamera,lonLatToMercator,mercatorToLonLat} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX, normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {createSettledHud,hudGroundScale} from '../src/viewer-runtime.js';
import type {MapFieldStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
import {isWestward,westwardId} from '../contracts/westward.js';
import {createTerritoryEffects} from './history-changes.js';
import {loadHistoryFootprints,loadLandLayer} from './north-america.js';
import {meterShot} from '../../b-code-拍照模式/contracts/film-lighting.js';
import {landViews,type LandView,calendarDayMs,historicalDateAt,historicalEventsAt,parseHistoricalProject,loadHistoricalProject,type HistoryProjectInfo,type HistoricalTimeline} from '../contracts/project.js';
import type {NomosMap,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {createHistoricalBorderRenderer} from './borders.js';
import {historicalFrameView,historicalFilmLighting,createArcticWater,type HistoricalShot} from './render-layers.js';
export {createHistoricalEventLayer} from './events.js';
export {createHistoricalBorderRenderer} from './borders.js';
export {createHistoricalRegionLayer} from './region-layer.js';
import {queryHistoricalEvents} from './map-events.js';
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
 const borders=createHistoricalBorderRenderer(map.renderer.gpu?.planes);
 const arctic=createArcticWater();
 let loaded:{timeline:HistoricalTimeline;view:MapViewSettings;config:FrameConfig;shot:HistoricalShot;
  changes?:ReturnType<typeof createTerritoryEffects>;land?:Awaited<ReturnType<typeof loadLandLayer>>}|undefined;
 const inserts=createInsetLibrary(signal);
 let lookahead:ReturnType<typeof insetLookahead>|undefined;
 let windowAt:ReturnType<typeof insetTrack>|undefined;
 let picture:PreparedInset|undefined;
 let cue:JourneyFrame|undefined,opening:OpeningStage|undefined;
 const restore=map.prepareFrame(frame=>{
  if(!loaded)return;
  const {timeline,land,config}=loaded;
  if(frame.globeFrame)meterShot(frame.globeFrame);
  if(cue||opening)beginEventFrame(frame,'project');
  else if(!timeline.regionCountry&&timeline.events?.length){
   const pass=beginEventFrame(frame,'project');
   if(pass.opacity)pass.surface=historicalEventsAt(timeline,frame.historyDate!);
  }
  if(opening?.cover&&opening.u<5.5){
   frame.administrativeLabels=false;
   if(frame.provinceAtlas)frame.provinceAtlas={...frame.provinceAtlas,labels:[]};
  }
  if(!opening)land?.flash?.(frame,timeline,cue);
  if(!timeline.regionCountry&&timeline.boundaries?.length)frame.externalTerritories=true;
  if(!timeline.shots&&timeline.terrainPrediction&&config.camera&&config.administrativeLabelScale)
   frame.administrativeLabelScale=config.administrativeLabelScale;
 });
 const territories=map.registerLayer('territories',async f=>{
  if(!loaded)return;
  if(f.globeFrame)await arctic.draw(f.ctx.canvas,f.globe,f.globeFrame);
  const {timeline}=loaded;
  if(!timeline.regionCountry&&timeline.boundaries?.length&&f.state.regionFill)
   await borders(f.ctx,f.camera,f.state,timeline,f.state.historyDate!);
 });
 const departure=map.registerLayer('territoryEffects',f=>{
  if(!opening){loaded?.land?.departure?.(f,loaded.timeline,cue);loaded?.changes?.(f,cue);}
 });
 const annotations=map.registerLayer('annotations',f=>{
  if(!loaded)return;
  const {timeline,land,config}=loaded,date=f.state.historyDate!;
  if(opening&&!opening.panel)return;
  f.ctx.save();
  if(opening)f.ctx.globalAlpha*=opening.panel;
  if(f.state.regionFill&&land)
   land.draw(f.ctx,f,f.width,f.height,date,timeline.landView??'off',undefined,!cue,cue);
  const hudRect=paintHud(f.width,f.camera,0,hudGroundScale(f.camera.scale,f.globe.lat),date);
  if(picture)drawInset(f.ctx,picture,f.width,f.height,{hud:hudRect});
  f.ctx.restore();
 });
 const eventSlot=map.registerLayer('events',f=>{
  if(!loaded||!cue||!f.globeFrame||opening&&!opening.panel)return;
  f.ctx.save();
  if(opening)f.ctx.globalAlpha*=opening.panel;
  drawJourney(f.ctx,loaded.timeline,cue,f.globe,f.globeFrame,f.width,f.height,!!f.state.eventsOverlay,
   !!f.state.regionFill,style.legend,undefined,undefined,f.state.eventFrame);
  f.ctx.restore();
 });
 return {
  async loadVideoProject(input,config){
   loaded=undefined;cue=undefined;picture=undefined;opening=undefined;
   const {payload:timeline}=await loadHistoricalProject(input,()=>queryHistoricalEvents(signal));
   if(timeline.direction&&!timeline.shots)throw Error('请通过历史地图宿主加载已编排的镜头表');
   const {eventImages,historySidebar,exportFrames,...mapConfig}=config;
   timeline.sidebar=await prepareSidebar(historySidebar??projectSidebar(timeline));
   const view=historicalFrameView(mapConfig);
   if(timeline.opening?.cover){
    // The deterministic map keeps its last render settings. Always restore
    // the body from the original view, including after a reverse seek.
    const base=map.getView();
    view.blend={...base.blend,...view.blend};
    view.layers={...base.layers,...view.layers};
    view.displayQuality??=base.displayQuality;
    view.terrainFractal??=base.terrainFractal;
    view.crossSamples??=base.crossSamples;
    view.contourDetail??=base.contourDetail;
    view.globeAtmosphere??=base.globeAtmosphere;
   }
   const requested=(config as FrameConfig&{landView?:LandView}).landView;
   if(isWestward(timeline))
    timeline.landView=requested&&landViews.includes(requested)?requested:timeline.landView??'changes';
   const westward=isWestward(timeline);
   const home=timeline.direction?.home??(westward?'USA':undefined);
   const footprints=home?loadHistoryFootprints(signal,!westward):undefined;
   const showLand=westward&&timeline.landView!=='off'&&(view.layers?.regionFill??map.renderer.state.regionFill);
   const shot=frameHistoricalMap(timeline,config.width,config.height,config.camera);
   const [areas,land]=await Promise.all([footprints,showLand?loadLandLayer(signal,style,footprints):undefined,
    document.fonts.ready,logo.decode()]);
   const lighting=historicalFilmLighting(timeline,shot.camera,home?areas?.[home]:undefined);
   const offset=openingFrames(timeline);
   const art=eventIllustrations(timeline);
   windowAt=insetTrack(timeline,timeline.landView??'off',eventImages,view.layers?.regionFill??map.renderer.state.regionFill,art);
   lookahead=exportFrames&&timeline.shots?insetLookahead(timeline.shots,
    {first:exportFrames.first-offset,end:exportFrames.end-offset},timeline.fps,
    timeline.landView??'off',eventImages,view.layers?.regionFill??map.renderer.state.regionFill,art):undefined;
   loaded={timeline,view:{...view,...lighting},config,shot,land,changes:createTerritoryEffects(timeline)};
  },
  async renderAt(time){
   if(!loaded)throw Error('历史地图项目尚未加载');
   const {timeline,view,config,shot}=loaded;
   const {width,height}=config;
   const position=filmPosition(timeline,time);
   const {index,bodyFrame,bodyTime,credits}=position;
   if(credits?.black===1){
    drawCredits(ensureRenderSurface(width,height).getContext('2d')!,timeline.credits!,credits,width,height);
    return;
   }
   opening=position.opening;
   const upcoming=lookahead?.(bodyFrame);
   if(upcoming)void inserts.prepare(upcoming,height,view).catch(()=>{});
   cue=journeyAt(timeline,bodyTime);
   const date=opening?.coverDate??cue?.date??historicalDateAt(timeline,bodyTime);
   if(map.renderer.state.historyDate!==date)await map.seekHistoryDate(date,signal);
   const item=opening?undefined:windowAt?.(cue);
   picture=item?await inserts.prepare(item,height,view):undefined;
   const camera=opening?openingCamera(timeline,shot.camera,opening,[width,height]):cue?.camera??shot.camera;
   const plate=opening?.coverDate?westwardPlate(width,view.sunLon,height):undefined;
   const shotView=opening?{...view,...plate,blend:openingBlend({...map.renderer.state.blend,...view.blend},opening)}:view;
   const frameIndex=credits?openingFrames(timeline)+bodyFrame:index;
   const surface=await map.renderFrame({...shotView,width,height,camera,videoFrame:{index:frameIndex,fps:timeline.fps}});
   const ctx=surface.getContext('2d')!;
   if(opening){
    drawOpening(ctx,timeline,shot.camera,opening,logo,width,height,camera);
    if(opening.hud){
     ctx.save();ctx.globalAlpha=opening.hud;
     const {lat:latitude}=mercatorToLonLat(camera.x,camera.y);
     drawMapHud(ctx,camera,width,(opening.u-7.5)*1.75,0,hudGroundScale(camera.scale,latitude),date,logo);
     ctx.restore();
    }
    return;
   }
   ctx.drawImage(hud,0,0);
   if(credits){drawCredits(ctx,timeline.credits!,credits,width,height);return;}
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
  dispose(){borders.dispose();arctic.dispose();inserts.clear();restore();territories();departure();annotations();eventSlot();loaded=undefined;document.getElementById('renderSurface')?.remove();},
 };
}

function mountHistoricalTimeline(panel:HTMLElement,options:{
 project:ReturnType<typeof parseHistoricalProject>;
 originalSidebar?:HistoricalTimeline['sidebar'];
 currentDate():string;
 dateChanged(date:string,playback?:boolean,cue?:JourneyFrame,opening?:OpeningStage,credits?:CreditsStage):void;
 pauseMapTimeline():void;
 exportView():MapViewSettings & {landView?:LandView;administrativeLabelScale?:number};
 currentCamera?(resolution:[number,number]):ViewSettings['camera'];
 beforeExport():Promise<void>|void;
}){
 const title=panel.querySelector<HTMLElement>('[data-history-title]')!,range=panel.querySelector<HTMLInputElement>('[data-history-seek]')!;
 const play=panel.querySelector<HTMLButtonElement>('[data-history-play]')!,exportButton=panel.querySelector<HTMLButtonElement>('[data-history-export]')!;
 const status=panel.querySelector<HTMLElement>('[data-history-task-status]')!;
 const cancel=panel.querySelector<HTMLButtonElement>('[data-history-cancel]')!;
 cancel.hidden=true;
 const payload=options.project.payload;
 const fromStart=panel.querySelector<HTMLButtonElement>('[data-history-from-start]')!;
 const {startDate,endDate}=payload;
 const duration=filmDuration(payload),offset=openingFrames(payload)/payload.fps;
 const controller=new AbortController();
 let time=0,started:number|undefined,frame=0;
 function seek(value:number,publish=true,playback=false){
  time=Math.min(duration,Math.max(0,value));
  range.value=String(time);
  const {bodyTime,opening,credits}=filmPosition(payload,time);
  const date=opening?.coverDate??historicalDateAt(payload,bodyTime);
  range.setAttribute('aria-valuetext',credits?'片尾 · 参考资料':opening?'片头 · '+date:date);
  if(publish)options.dateChanged(date,playback,journeyAt(payload,bodyTime),opening,credits);
 }
 const music=mountHistoryMusic(panel,controller.signal,pause);
 function pause(){cancelAnimationFrame(frame);frame=0;started=undefined;play.textContent='播放';music.pause();}
 mountSidebar(panel,options.project.payload,options.originalSidebar,controller.signal,
  ()=>{options.pauseMapTimeline();pause();},()=>Math.max(0,time-offset),body=>seek(body+offset));
 function syncDate(date:string){
  pause();
  if(payload.shots){seek(date<=startDate?0:offset+journeyTime(payload,date),false);return;}
  const start=Date.parse(startDate),end=Date.parse(endDate);
  if(date<=startDate){seek(0,false);return;}
  if(date>=endDate){seek(duration,false);return;}
  // Seek to the middle of the target day so the date calculation floors to that day.
  seek(offset+(Date.parse(date)-start+calendarDayMs/2)/(end-start)*(payload.duration-1),false);
 }
 function tick(now:number){
  started??=now-time*1000;
  seek((now-started)/1000,true,true);
  if(time>=duration)pause();else frame=requestAnimationFrame(tick);
 }
 function playFromPosition(){
  options.pauseMapTimeline();
  if(time>=duration)seek(0);
  music.play(time);
  play.textContent='暂停';frame=requestAnimationFrame(tick);
 }
 play.onclick=()=>frame?pause():playFromPosition();
 fromStart.hidden=!offset;
 fromStart.onclick=()=>{pause();seek(0);playFromPosition();};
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
  if(isWestward(payload)&&lookup.has('westward-treaty-greenville'))event.value='westward-treaty-greenville';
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
   await options.beforeExport();
   const {signal}=controller;
   signal.throwIfAborted();
   // Get the ticket even when the mode closes during submission, then cancel it.
   let task=await callTool<HistoryTask>(tools.export,{project:{...options.project,payload},view,slice,musicClipId:music.clipId()});
   const {taskId}=task;
   const stop=()=>{
    if(!signal.aborted)cancel.disabled=true;
    void callTool(tools.cancel,{taskId}).catch(error=>{
     if(!signal.aborted){cancel.disabled=false;status.textContent=error.message;}
    });
   };
   if(signal.aborted){stop();return;}
   signal.addEventListener('abort',stop,{once:true});
   cancel.hidden=cancel.disabled=false;
   cancel.onclick=stop;
   try{
    while(task.state==='running'){
     status.textContent=cancel.disabled?'正在取消…':'导出中 '+Math.round(task.progress*100)+'%';
     await new Promise(resolve=>setTimeout(resolve,750));
     signal.throwIfAborted();
     task=await callTool<HistoryTask>(tools.status,{taskId},signal);
    }
    status.textContent=task.output?'视频已导出至 '+task.output:task.error||'历史导出失败';
   }finally{
    signal.removeEventListener('abort',stop);
    if(!signal.aborted){cancel.hidden=true;cancel.onclick=null;}
   }
  }catch(error){if(!controller.signal.aborted)status.textContent=(error as Error).message;}
  finally{if(!controller.signal.aborted)clipButton.disabled=exportButton.disabled=false;}
 }
 title.textContent=options.project.payload.title;
 panel.querySelector<HTMLElement>('[data-history-range]')!.textContent=`${startDate} — ${endDate} · ${Math.floor(duration/60)} 分 ${Math.floor(duration%60)} 秒`+(offset?' · 含片头 '+offset+' 秒':'')+
  (payload.credits?' · 片尾 '+Math.round(creditsFrames(payload)/payload.fps)+' 秒':'');
 status.textContent='';clipButton.disabled=exportButton.disabled=false;range.max=String(duration);syncDate(options.currentDate());
 return {syncDate,seek:(body:number)=>seek(offset+body),pause,dispose(){pause();controller.abort();cancel.hidden=true;cancel.onclick=null;play.onclick=fromStart.onclick=null;range.oninput=null;clipButton.onclick=exportButton.onclick=null;}};
}

type HistoricalViewControls=Pick<Required<ViewSettings>,'globeLighting'|'sunLon'|'displayQuality'>;

function timeFromSunLongitude(longitude:number){
 const minutes=(Math.round(720-longitude*4)+1440)%1440;
 return [Math.floor(minutes/60),minutes%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function mountHistoricalEditor(panel:HTMLElement,options:{
 initialView:HistoricalViewControls;
 beforeExport():Promise<void>|void;
 currentDate():string;
 dateChanged(date:string,playback?:boolean,cue?:JourneyFrame,opening?:OpeningStage,credits?:CreditsStage):void;
 pauseMapTimeline():void;
 viewChanged(view:Partial<HistoricalViewControls>):void;
 projectChanged?(project?:HistoricalTimeline):void;
 currentCamera?(resolution:[number,number]):ViewSettings['camera'];
 exportView():MapViewSettings & {landView?:LandView;administrativeLabelScale?:number};
 exit():void;
}){
 const countries=panel.querySelector<HTMLSelectElement>('[data-history-country]')!;
 const topicLabel=panel.querySelector<HTMLElement>('[data-history-topics]')!;
 const topics=panel.querySelector<HTMLSelectElement>('[data-history-topic]')!;
 let catalog:HistoryProjectInfo[]=[];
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

 async function selectCountry(id:string,topicId?:string){
  if(id===selected?.id&&!topicId&&controls)return;
  const choice=[...countries.options].find(option=>option.value===id);
  if(id&&!choice)return;
  selected=id?{id,name:choice!.text}:undefined;
  countries.value=id;
  options.pauseMapTimeline();
  request?.abort();controls?.dispose();controls=undefined;
  options.projectChanged?.();
  timeline.hidden=true;
  const available=catalog.filter(p=>p.country===id);
  topics.replaceChildren(...available.map(p=>new Option(p.title,p.id)));
  topicLabel.hidden=available.length<2;
  if(!selected){status.textContent='左键点选要录制的国家。';return;}
  const topic=topicId?available.find(p=>p.id===topicId):available[0];
  if(!topic){status.textContent='已选中该国。此国家暂无制作项目。';return;}
  topics.value=topic.id;
  const controller=new AbortController();request=controller;
  status.textContent='正在查询发展历程…';
  try{
   const {project:raw}=await callTool<{project:unknown}>(tools.open,{id:topic.id},controller.signal);
   if(controller.signal.aborted)return;
   const project=await loadHistoricalProject(raw,()=>queryHistoricalEvents(controller.signal));
   if(controller.signal.aborted)return;
   if(!project.payload.topicId&&topic.id===westwardId&&isWestward(project.payload))project.payload.topicId=westwardId;
   if(project.payload.topicId!==topic.id||project.payload.regionCountry!==id)throw Error('专题与所选国家不符');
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
 topics.onchange=()=>void selectCountry(countries.value,topics.value);
 return {
  selectCountry,
  setCountries(entries:{id:string;name:string}[],projects:HistoryProjectInfo[]){
   catalog=projects;
   const items=[...entries];
   for(const p of projects)if(!items.some(item=>item.id===p.country))items.push({id:p.country,name:p.country});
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
  dispose(){request?.abort();controls?.dispose();topics.onchange=null;countries.onchange=null;lighting.onchange=null;time.oninput=null;quality.oninput=null;close.onclick=null;},
 };
}
