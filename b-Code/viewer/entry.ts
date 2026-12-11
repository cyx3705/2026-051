import type {FrameConfig,VideoRenderAPI,ViewSettings} from '../src/engine-types.js';
import {DEG,GlobeCamera,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {DISPLAY_QUALITY_MIN, DISPLAY_QUALITY_MAX, normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {composeMapLayers,createSettledHud,drawTerrainRelief,ensureRenderSurface,hudGroundScale} from '../src/viewer-runtime.js';
import {calendarDayMs,historicalDateAt,historicalEventsAt,parseHistoricalProject,westwardPolityId,westwardProjectEndpoint,type HistoricalTimeline} from '../contracts/project.js';
import {createHistoricalEventLayer} from './events.js';
import type {HistoricalLayers,HistoricalShot} from './render-layers.js';
export {historicalBaseView,prepareHistoricalLayers} from './render-layers.js';
export {createHistoricalEventLayer} from './events.js';
export {createHistoricalBorderRenderer} from './borders.js';
export {createHistoricalRegionLayer} from './region-layer.js';
export {createMapHistoricalEvents} from './map-events.js';

const draftLabel='历史疆界待接入';

export function frameHistoricalMap(timeline:HistoricalTimeline,width:number,height:number,view?:FrameConfig['camera']):HistoricalShot{
 const [west,south,east,north]=timeline.viewBounds;
 const min=lonLatToMercator(west*DEG,south*DEG),max=lonLatToMercator(east*DEG,north*DEG);
 const camera=timeline.terrainPrediction&&view?{...view}:
  {x:(min.x+max.x)/2,y:(min.y+max.y)/2,scale:Math.max((max.x-min.x)/width,(max.y-min.y)/height)*1.12};
 const globe=new GlobeCamera();
 globe.syncFromMercator(camera);
 globe.pitch=0;
 globe.bearing=0;
 globe.syncToMercator(camera);
 return {camera,globe};
}

export function createHistoricalRenderer(prepareLayers:(shot:HistoricalShot,config:FrameConfig,timeline:HistoricalTimeline)=>Promise<HistoricalLayers>):VideoRenderAPI{
 const hud=document.createElement('canvas'),paintHud=createSettledHud(hud);
 const events=createHistoricalEventLayer();
 let eventStyle:FrameConfig['situationStyle'];
 let eventsVisible=true;
 let loaded:{timeline:HistoricalTimeline;layers:HistoricalLayers;surface:HTMLCanvasElement;ctx:CanvasRenderingContext2D;shot:HistoricalShot}|undefined;
 return {
  async loadVideoProject(input,config){
   const {payload:timeline}=parseHistoricalProject(input);
   eventStyle=config.situationStyle;
   eventsVisible=config.layers?.eventOverlay!==false;
   loaded?.layers.dispose?.();loaded=undefined;
   const shot=frameHistoricalMap(timeline,config.width,config.height,config.camera);
   const layers=await prepareLayers(shot,config,timeline);
   await document.fonts.ready;
   const surface=ensureRenderSurface(config.width,config.height);
   loaded={timeline,layers,surface,ctx:surface.getContext('2d')!,shot};
  },
  async renderAt(time){
   if(!loaded)throw Error('历史地图项目尚未加载');
   const {ctx,layers,timeline,surface,shot}=loaded;
   const {width,height}=surface;
   const date=historicalDateAt(timeline,time);
   await composeMapLayers({
    terrain:()=>ctx.drawImage(layers.terrain,0,0,width,height),
    territories:()=>layers.drawTerritories(ctx,timeline,date),
    relief(){if(layers.relief)drawTerrainRelief(ctx,layers.relief,width,height);},
    lines:()=>layers.drawLines(ctx,date),
    referenceBorders:()=>layers.drawReferenceBorders(ctx),
    cities:()=>layers.drawCities(ctx,date),
    events(){
     if(eventsVisible&&timeline.events?.length){
      events.draw(ctx,historicalEventsAt(timeline,date),shot.camera,shot.globe,layers.globeFrame??null,width,height,eventStyle);
     }
    },
   });
   paintHud(width,shot.camera,0,hudGroundScale(shot.camera.scale,shot.globe.lat),date);
   ctx.drawImage(hud,0,0);
   const size=Math.max(10,Math.round(width/45)),pad=Math.max(6,Math.round(width/50));
   ctx.font=`${size}px Georgia, serif`;
   const footer=timeline.regionCountry||timeline.boundaries?.length?timeline.title:`${timeline.title} · 流程样片 · ${draftLabel}`;
   const y=height-pad-size*2;
   ctx.fillStyle='#f2ead8';
   ctx.fillRect(pad,y,ctx.measureText(footer).width+pad,size*2);
   ctx.fillStyle='#252821';ctx.textBaseline='middle';
   ctx.fillText(footer,pad*1.5,y+size);
  },
  dispose(){events.dispose();loaded?.layers.dispose?.();loaded=undefined;document.getElementById('renderSurface')?.remove();},
 };
}

function mountHistoricalTimeline(panel:HTMLElement,options:{
 project:ReturnType<typeof parseHistoricalProject>;
 currentDate():string;
 dateChanged(date:string,playback?:boolean):void;
 pauseMapTimeline():void;
 exportView():ViewSettings;
 currentCamera?(resolution:[number,number]):ViewSettings['camera'];
 fetch(path:string,init?:RequestInit):Promise<Response>;
}){
 const title=panel.querySelector<HTMLElement>('[data-history-title]')!,range=panel.querySelector<HTMLInputElement>('[data-history-seek]')!;
 const play=panel.querySelector<HTMLButtonElement>('[data-history-play]')!,exportButton=panel.querySelector<HTMLButtonElement>('[data-history-export]')!;
 const status=panel.querySelector<HTMLElement>('[data-history-task-status]')!;
 const {duration,startDate,endDate}=options.project.payload;
 const controller=new AbortController();
 let taskId:string|undefined,time=0,started:number|undefined,frame=0,timer:ReturnType<typeof setTimeout>|undefined;
 function seek(value:number,publish=true,playback=false){
  time=Math.min(duration,Math.max(0,value));
  range.value=String(time);
  const date=historicalDateAt(options.project.payload,time);
  range.setAttribute('aria-valuetext',date);
  if(publish)options.dateChanged(date,playback);
 }
 function pause(){cancelAnimationFrame(frame);frame=0;started=undefined;play.textContent='播放';}
 function syncDate(date:string){
  pause();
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
 async function checkTask(){
  try{
   const response=await options.fetch(`/tasks/${encodeURIComponent(taskId!)}`,{signal:controller.signal});
   if(!response.ok)throw Error('无法读取导出进度');
   const task=await response.json();
   if(task.state==='running'||task.state==='queued'){
    status.textContent=`导出中 ${Math.round(task.progress*100)}%`;
    timer=setTimeout(checkTask,1200);
   }else{
    status.textContent=task.state==='completed'?`视频已导出：${task.output}`:`导出${task.state==='cancelled'?'已取消':'失败'} · ${task.message}`;
    taskId=undefined;exportButton.disabled=false;
   }
  }catch(error){if(!controller.signal.aborted){status.textContent=(error as Error).message;exportButton.disabled=false;}}
 }
 play.onclick=()=>{
  if(frame){pause();return;}
  options.pauseMapTimeline();
  if(time>=duration)seek(0);
  play.textContent='暂停';frame=requestAnimationFrame(tick);
 };
 range.oninput=()=>{options.pauseMapTimeline();pause();seek(Number(range.value));};
 exportButton.onclick=async()=>{
  if(taskId){exportButton.disabled=true;await checkTask();return;}
  exportButton.disabled=true;status.textContent='正在提交导出…';
  try{
   const view=options.exportView();
   if(options.project.payload.terrainPrediction)view.camera=options.currentCamera?.(options.project.payload.resolution);
   const response=await options.fetch('/tasks/export',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({project:options.project,view,generateCover:false}),signal:controller.signal});
   const task=await response.json();
   if(!response.ok)throw Error(task.error||'无法提交导出');
   taskId=task.id;
   await checkTask();
  }catch(error){if(!controller.signal.aborted){status.textContent=(error as Error).message;exportButton.disabled=false;}}
 };
 title.textContent=options.project.payload.title;
 panel.querySelector<HTMLElement>('[data-history-range]')!.textContent=`${startDate} — ${endDate}`;
 status.textContent='';exportButton.disabled=false;range.max=String(duration);syncDate(options.currentDate());
 return {syncDate,pause,dispose(){pause();clearTimeout(timer);controller.abort();play.onclick=null;range.oninput=null;exportButton.onclick=null;}};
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
 dateChanged(date:string,playback?:boolean):void;
 pauseMapTimeline():void;
 viewChanged(view:Partial<HistoricalViewControls>):void;
 projectChanged?(project?:HistoricalTimeline):void;
 currentCamera?(resolution:[number,number]):ViewSettings['camera'];
 exportView():ViewSettings;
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
   controls=mountHistoricalTimeline(timeline,{...options,project});
   options.projectChanged?.(project.payload);
   status.textContent='';timeline.hidden=false;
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
  syncDetailQuality(value:number){quality.value=String(normalizeDisplayQuality(value));},
  pauseTimeline(){controls?.pause();},
  dispose(){request?.abort();controls?.dispose();countries.onchange=null;lighting.onchange=null;time.oninput=null;quality.oninput=null;close.onclick=null;},
 };
}
