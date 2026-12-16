import {beginEventFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-frame.js';
import {openingCamera,type OpeningStage} from '../contracts/history-opening.js';
import {drawCredits,drawOpening,openingBlend} from './history-opening.js';
import type {CreditsStage} from '../contracts/history-credits.js';
import {journeyAt,journeyTime,previewCamera,type JourneyFrame} from '../contracts/journey.js';
import {drawJourney,eventPanelLayout} from './history-caption.js';
import {mountPanel,type NomosModeContext} from './mode.js';
import html from '../modes/historical-map/panel.html';
import {createHistoricalRenderer,frameHistoricalMap,mountHistoricalEditor} from './entry.js';
import {stillCamera,createInsetLibrary,drawInset,type PreparedInset} from './inset.js';
import {mountEventImages,historyInset,archiveInset,eventIllustrations,insetTrack} from './history-insets.js';
import {mountLandInspector} from './north-america.js';
import {isWestward,westwardId,westwardPolityId} from '../contracts/westward.js';
import {createTerritoryEffects} from './history-changes.js';
import {historyProjectsEndpoint,westwardProjectEndpoint,type HistoryProjectInfo,type HistoricalTimeline} from '../contracts/project.js';

declare const NOMOS_MAPLAB_LOGO:string;
export async function mount(ctx:NomosModeContext){
 const {map,hostControls,signal}=ctx;
 const {state,camera,gpu}=map.renderer;
 if(!gpu)throw Error('历史地图需要 WebGL2');
 const style=await hostControls.useMapFields();
 if(state.exportMode){
  if(new URLSearchParams(location.search).has('still')){
   hostControls.registerRenderApi(stillCamera(map,signal));
   const unmount=map.prepareFrame(frame=>{
    frame.administrativeLabels=false;
    if(frame.provinceAtlas)frame.provinceAtlas={...frame.provinceAtlas,labels:[]};
   });
   return {unmount};
  }
  const api=createHistoricalRenderer(map,signal,style);
  hostControls.registerRenderApi(api);
  return {unmount:()=>api.dispose()};
 }
 const {panel,request,pick}=mountPanel(ctx,html);
 const hudStart=document.getElementById('openControl'),hudEnd=document.getElementById('jumpMapYear');
 const tools=document.getElementById('mapTools')?.closest('.map-dock');
 const currentDate=()=>state.historyDate??'2000-01-01';
 const hud=document.getElementById('cornerHud');
 const oldHudOpacity=hud?.style.opacity;
 const logo=new Image();logo.src=NOMOS_MAPLAB_LOGO;
 let opening:OpeningStage|undefined;
 let credits:CreditsStage|undefined;
 function setStage(value?:OpeningStage,end?:CreditsStage){
  if(!opening&&!value&&!credits&&!end)return;
  opening=value;credits=end;
  if(hud)hud.style.opacity=credits?String(1-credits.black):opening?String(opening.hud):oldHudOpacity;
 }
 let pending:{date:string;cue?:JourneyFrame;opening?:OpeningStage;credits?:CreditsStage}|undefined,seeking=false;
 let directed:JourneyFrame|undefined;
 let active:HistoricalTimeline|undefined;
 let changes:ReturnType<typeof createTerritoryEffects>;
 const inspector=mountLandInspector(panel,signal,style,map.invalidate,date=>{
  hostControls.pauseTimeline();editor.pauseTimeline();editor.syncDate(date);
  void seek(date,active?.shots?journeyAt(active,journeyTime(active,date)):undefined);
 });
 const inserts=createInsetLibrary(signal);
 const cameraStatus=panel.querySelector<HTMLElement>('[data-camera-status]')!;
 let shown:PreparedInset|undefined,pendingKey:JourneyFrame['shot']|string|undefined;
 let ahead:JourneyFrame['shot']|undefined;
 let art=eventIllustrations();
 let track:{mode:HistoricalTimeline['landView'];fill:boolean;at:ReturnType<typeof insetTrack>}|undefined;
 function prefetch(cue:JourneyFrame){
  const mode=active?.landView??'off';
  if(!active?.shots)return;
  const start=cue.shot.start;
  const pictures=images.list();
  const lookup=(s:JourneyFrame['shot'])=>historyInset(s,mode,pictures,!!state.regionFill)??archiveInset(s,art);
  const next=active.shots.find(s=>s.start>start&&s.start<=start+60*active!.fps&&lookup(s));
  if(!next||next===ahead)return;
  ahead=next;
  const item=lookup(next)!;
  // Retry a failed preload when the corresponding shot reaches the screen.
  void inserts.prepare(item,state.height,map.getView()).catch(()=>{if(ahead===next)ahead=undefined;});
 }
 const images=mountEventImages(panel,signal,()=>{track=undefined;ahead=undefined;map.invalidate();},shot=>{
  hostControls.pauseTimeline();
  const fps=active!.fps;
  editor.seek((shot.start+Math.min(Math.round(.9*fps),Math.floor((shot.end-shot.start)*.6)))/fps);
 });
 function prepareInset(fill:boolean){
  const shot=directed?.shot;
  const mode=active?.landView??'off';
  if(active&&(!track||track.fill!==fill||track.mode!==mode))
   track={mode,fill,at:insetTrack(active,mode,images.list(),fill,art)};
  const item=opening?undefined:track?.at(directed);
  if(!item){
   if(pendingKey!==undefined)cameraStatus.textContent='';
   shown=undefined;pendingKey=undefined;return;
  }
  const current=item.source.kind==='image'?item.source.src:item.source.kind==='archive'?item.source.sha256:shot;
  if(pendingKey===current){
   if(shown){shown.title=item.title;shown.caption=item.caption;shown.opacity=item.opacity;}
   return;
  }
  shown=undefined;pendingKey=current;
  cameraStatus.textContent=item.source.kind==='camera'?'正在拍摄局部地图…':'';
  void inserts.prepare(item,state.height,map.getView()).then(value=>{
   if(!signal.aborted&&pendingKey===current){
    shown=value;cameraStatus.textContent='';map.invalidate();
   }
  }).catch(error=>{
   if(!signal.aborted&&pendingKey===current)cameraStatus.textContent='插图加载失败。'+error.message;
  });
 }
 const removeFlash=map.prepareFrame(frame=>{
  if(opening){
   beginEventFrame(frame,'project');
   frame.blend=openingBlend(frame.blend,opening);
   frame.polityInkGain=(frame.polityInkGain??1)*opening.fields;
   if(!opening.fields||opening.coverDate){
    frame.administrativeLabels=false;
    if(frame.provinceAtlas)frame.provinceAtlas={...frame.provinceAtlas,labels:[]};
   }
  }else if(directed&&directed.date===frame.historyDate){beginEventFrame(frame,'project');inspector.flash(frame,directed);}
 });
 panel.addEventListener('toggle',()=>map.invalidate(),{signal,capture:true});
 const departure=map.registerLayer('territoryEffects',f=>{
  if(!opening&&directed&&directed.date===f.state.historyDate){inspector.departure(f,directed);changes?.(f,directed);}
 });
 const overlay=map.registerLayer('annotations',f=>{
  inspector.syncLegend(!!f.state.regionFill);
  if(opening&&active){
   const left=tools?.getBoundingClientRect().right??0,right=panel.getBoundingClientRect().left;
   const first=active.shots?.[0].camera??frameHistoricalMap(active,...active.resolution).camera;
   if(right-left>f.width*.4)drawOpening(f.ctx,active,first,opening,logo,f.width,f.height,f.camera,left,right);
   else drawOpening(f.ctx,active,first,opening,logo,f.width,f.height,f.camera);
   if(!opening.panel)return;
  }
  f.ctx.save();
  if(opening)f.ctx.globalAlpha*=opening.panel;
  if(active&&f.state.regionFill)inspector.draw(f.ctx,f,f.width,f.height,currentDate(),
   directed?.date===currentDate()?directed:undefined);
  if(active&&directed&&directed.date===f.state.historyDate&&f.globeFrame){
   prepareInset(!!f.state.regionFill);
   if(shown){
    const x=hudStart?.getBoundingClientRect().left,end=hudEnd?.getBoundingClientRect().right;
    drawInset(f.ctx,shown,f.width,f.height,{
     hud:x!==undefined&&end!==undefined&&end>x?{x,width:end-x}:undefined,
     dock:tools?.getBoundingClientRect(),
     right:eventPanelLayout(f.width,f.height,panel.getBoundingClientRect().top).left,
    });
   }
  }
  f.ctx.restore();
 });
 const eventSlot=map.registerLayer('events',f=>{
  if(!active||!directed||directed.date!==f.state.historyDate||!f.globeFrame||opening&&!opening.panel)return;
  f.ctx.save();
  if(opening)f.ctx.globalAlpha*=opening.panel;
  drawJourney(f.ctx,active,directed,f.globe,f.globeFrame,f.width,f.height,!!f.state.eventsOverlay,
   !!f.state.regionFill,style.legend,panel.getBoundingClientRect().top,undefined,f.state.eventFrame);
  f.ctx.restore();
  if(credits&&active.credits){
   const left=tools?.getBoundingClientRect().right??0,right=panel.getBoundingClientRect().left;
   if(right-left>f.width*.35)drawCredits(f.ctx,active.credits,credits,f.width,f.height,left,right);
   else drawCredits(f.ctx,active.credits,credits,f.width,f.height);
  }
 });
 function applyCamera(){
  if(!active||(!directed&&!opening))return;
  const box=panel.getBoundingClientRect();
  const {width,height}=state;
  const left=tools?.getBoundingClientRect().right??0;
  const right=Math.min(box.left,eventPanelLayout(width,height,box.top).left);
  const first=directed?.camera??frameHistoricalMap(active,...active.resolution).camera;
  const pose=opening?openingCamera(active,first,opening):first;
  const camera=previewCamera(pose,active.resolution,width,height,left,right);
  map.setView({projection:'globe',globePitch:0,camera});
 }
 const resize=new ResizeObserver(applyCamera);
 resize.observe(panel);
 if(tools)resize.observe(tools);
 signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
 async function seek(date:string,cue?:JourneyFrame,stage?:OpeningStage,end?:CreditsStage){
  pending={date,cue,opening:stage,credits:end};
  if(seeking)return;
  seeking=true;
  try{
   while(pending&&!signal.aborted){
    const next=pending;pending=undefined;
    if(next.date!==currentDate())await map.seekHistoryDate(next.date,signal);
    if(signal.aborted)break;
    // Commit the prepared frame even when playback has queued a newer date.
    // Otherwise a continuous clock can starve the camera and caption updates.
    const changed=directed?.shot!==next.cue?.shot;
    directed=next.cue;setStage(next.opening,next.credits);
    if(changed&&directed){
     prepareInset(!!state.regionFill);
     prefetch(directed);
    }
    images.follow(directed?.shot);
    applyCamera();
    map.invalidate();
   }
  }catch(error){if(!signal.aborted)editor.reportRegionError(error as Error);}
  finally{seeking=false;}
 }
 // An older Studio backend can still serve the original topic after a
 // frontend refresh. Keep this fallback limited to a missing catalog route.
 let legacy=false;
 const editor=mountHistoricalEditor(panel,{
  queryEvents:signal=>map.map.queryEvents({signal}),
  initialView:{globeLighting:state.globeLighting,sunLon:state.sunLon,displayQuality:state.displayQuality},
  fetch:(path,init)=>request(legacy&&path.startsWith(historyProjectsEndpoint)?westwardProjectEndpoint:path,init),
  currentDate,dateChanged:(date,_,cue,stage,end)=>{inspector.clearSelection();void seek(date,cue,stage,end);},pauseMapTimeline:hostControls.pauseTimeline,
  projectChanged(project){
   active=project;directed=undefined;setStage();
   changes=createTerritoryEffects(project);
   if(isWestward(project))project.landView??='changes';
   inspector.set(project);
   art=eventIllustrations(project);
   track=undefined;
   images.set(project?.shots,art);pendingKey=shown=ahead=undefined;
   cameraStatus.textContent='';
   if(!project)inserts.clear();
   if(!project)return;
   if(project.shots){
    const day=currentDate()<project.startDate||currentDate()>project.endDate?project.startDate:currentDate();
    editor.syncDate(day);
    void seek(day,journeyAt(project,journeyTime(project,day)));
    return;
   }
   map.setView({camera:frameHistoricalMap(project,state.width,state.height).camera});
   if(currentDate()<project.startDate||currentDate()>project.endDate){
    editor.syncDate(project.startDate);void seek(project.startDate);
   }
  },
  currentCamera:resolution=>({...camera,scale:camera.scale*state.height/resolution[1]}),
  viewChanged:view=>map.setView(view),exportView:()=>{
   return {...map.getView(),eventImages:images.list(),landView:active?.landView,administrativeLabelScale:camera.scale};
  },
  exit:hostControls.close,
 });
 const click=map.on('click',async({x,y})=>{const id=await pick(x,y);if(id&&!signal.aborted)void editor.selectCountry(id);});
 const {countries,aliases}=await map.renderer.countries();
 const names=countries.map(({id,name})=>({id,name:aliases?.[id]??name??id}));
 try{
  const response=await request(historyProjectsEndpoint,{signal});
  legacy=response.status===404;
  if(!legacy&&!response.ok)throw Error((await response.json()).error||'无法读取历史专题目录');
  const projects:HistoryProjectInfo[]=legacy?
   [{id:westwardId,home:'USA',country:westwardPolityId,title:'美国西进'}]:await response.json();
  editor.setCountries(names,projects);
  const history=new URLSearchParams(location.search).get('history');
  if(history!==null){
   const topic=projects.find(p=>p.id===(history||westwardId));
   if(!topic)throw Error('未注册的历史专题 '+history);
   await editor.selectCountry(topic.country,topic.id);
  }
 }catch(error){
  if(!signal.aborted){editor.reportRegionError(error as Error);}
 }
 return {unmount(){setStage();inserts.clear();resize.disconnect();click();overlay();eventSlot();departure();removeFlash();editor.dispose();}};
}
