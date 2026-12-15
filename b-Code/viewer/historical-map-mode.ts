import {mountPanel,type NomosModeContext} from './mode.js';
import html from '../modes/historical-map/panel.html';
import {createHistoricalRenderer,createMapHistoricalEvents,frameHistoricalMap,mountHistoricalEditor,prepareHistoricalLayers} from './entry.js';
import {westwardPolityId} from '../contracts/project.js';

export async function mount(ctx:NomosModeContext){
 const {map,hostControls,signal}=ctx;
 const {state,camera,gpu,getRecordLines}=map.renderer;
 if(!gpu)throw Error('历史地图需要 WebGL2');
 if(state.exportMode){
  const api=createHistoricalRenderer((shot,config,timeline)=>prepareHistoricalLayers(shot,config,timeline,{
   state,gpu,getLines:getRecordLines,renderbufferLimit:gpu.gl.getParameter(gpu.gl.MAX_RENDERBUFFER_SIZE),
  }));
  hostControls.registerRenderApi(api);
  return {unmount:()=>api.dispose()};
 }
 const {panel,request,pick}=mountPanel(ctx,html);
 const currentDate=()=>state.historyDate??'2000-01-01';
 const events=createMapHistoricalEvents({date:currentDate,year:()=>state.regionTimeline?state.regionYear:null,
  draw:map.invalidate,loaded:()=>{},fetch:request});
 let pending:string|undefined,seeking=false;
 async function seek(date:string){
  pending=date;
  if(seeking)return;
  seeking=true;
  try{
   while(pending&&!signal.aborted){
    const next=pending;pending=undefined;
    if(next===currentDate())continue;
    await map.seekHistoryDate(next,signal);
    events.advanceMonth(next);
   }
  }catch(error){if(!signal.aborted)editor.reportRegionError(error as Error);}
  finally{seeking=false;}
 }
 const editor=mountHistoricalEditor(panel,{
  initialView:{globeLighting:state.globeLighting,sunLon:state.sunLon,displayQuality:state.displayQuality},
  fetch:request,currentDate,dateChanged:seek,pauseMapTimeline:hostControls.pauseTimeline,
  projectChanged(project){
   events.setProject(project);
   if(!project)return;
   map.setView({camera:frameHistoricalMap(project,state.width,state.height).camera});
   if(currentDate()<project.startDate||currentDate()>project.endDate){
    editor.syncDate(project.startDate);void seek(project.startDate);
   }
  },
  currentCamera:resolution=>({...camera,scale:camera.scale*state.height/resolution[1]}),
  viewChanged:view=>map.setView(view),exportView:()=>{
   const {layers,...view}=map.getView();
   // Prediction sources are selected by the project. Only copy display toggles.
   const {terrainPrediction,...visibility}=layers??{};
   return {...view,administrativeLabelScale:camera.scale,layers:{...visibility,eventOverlay:true}};
  },
  exit:hostControls.close,
 });
 const draw=map.registerLayer('events',f=>events.draw(f.ctx,f.camera,f.globe,f.globeFrame,f.width,f.height,1));
 const click=map.on('click',async({x,y})=>{const id=await pick(x,y);if(id&&!signal.aborted)void editor.selectCountry(id);});
 void events.load().catch(e=>editor.reportRegionError(e));
 const {countries,aliases}=await map.renderer.countries();
 editor.setCountries(countries.map(({id,name})=>({id,name:aliases?.[id]??name??id})));
 if(new URLSearchParams(location.search).has('history'))await editor.selectCountry(westwardPolityId);
 return {unmount(){click();draw();editor.dispose();events.resetMonth();}};
}
