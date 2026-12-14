import {encodeVideo} from './encode-video.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-宿主/contracts/render-appearance.js';
import {NOMOS_RENDER_URL} from '../src/paths.js';
import {mapAppearance} from '../contracts/map-appearance.js';
import type {VideoRenderAPI,FrameConfig} from '../src/engine-types.js';
import {historicalTimelineEvents,parseHistoricalProject} from '../contracts/project.js';
import {readHistoricalEventField} from './events.js';

type Player=Window & {nomosRender:VideoRenderAPI};
export async function exportHistory(input:{project:unknown;view:FrameConfig},signal:AbortSignal,progress:(fraction:number)=>void){
 const project=parseHistoricalProject(input.project);
 const {payload}=project;
 const {resolution:[width,height],duration,fps}=payload;
 if(!payload.events)payload.events=historicalTimelineEvents(payload,(await readHistoricalEventField()).events);
 const appearance=input.view?.mapStyle?mapAppearance(input.view):await readRenderAppearance(NOMOS_RENDER_URL,signal);
 return encodeVideo({width,height,duration,fps,appearance,path:'/?render=1&mode=historical-map',
  filename:'historical-map-'+Date.now()+'.mp4',
  prepare:page=>page.evaluate(({project,config})=>(window as unknown as Player).nomosRender.loadVideoProject(project,config),
    {project,config:{...input.view,width,height,fps}}),
 },signal,progress);
}
