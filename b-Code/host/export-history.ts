import {encodeVideo} from './encode-video.js';
import {withHistoryMusic} from './music-clip.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-宿主/contracts/render-appearance.js';
import {NOMOS_RENDER_URL} from '../src/paths.js';
import type {VideoRenderAPI,FrameConfig} from '../src/engine-types.js';
import {parseHistoricalProject} from '../contracts/project.js';
import {resolveHistory} from './history-shots.js';

type Player=Window & {nomosRender:VideoRenderAPI};
export async function exportHistory(input:{project:unknown;view:FrameConfig;musicClipId?:string;slice?:{eventId:string;seconds:number}},signal:AbortSignal,progress:(fraction:number)=>void){
 const project=parseHistoricalProject(input.project);
 const {payload}=project;
 await resolveHistory(payload);
 const {resolution:[width,height],fps}=payload;
 let duration=payload.duration,startFrame=0;
 if(input.slice){
  const {eventId,seconds}=input.slice;
  const first=payload.shots?.find(s=>s.ids.includes(eventId));
  if(!first||!Number.isFinite(seconds)||seconds<=0)throw Error('无效的切片起点或片长');
  startFrame=Math.max(0,first.start-2*fps);
  duration=Math.min(seconds,payload.duration-startFrame/fps);
 }
 const appearance=await readRenderAppearance(NOMOS_RENDER_URL,signal,input.view);
 return withHistoryMusic(input.musicClipId,startFrame/fps,signal,music=>encodeVideo({width,height,duration,fps,appearance,startFrame,music,path:'/?render=1&mode=historical-map',
  filename:'historical-map-'+Date.now()+'.mp4',
  prepare:page=>page.evaluate(({project,config})=>(window as unknown as Player).nomosRender.loadVideoProject(project,config),
    {project,config:{...input.view,...appearance,width,height,fps,exportFrames:{first:startFrame,end:startFrame+Math.ceil(duration*fps-1e-8)}}}),
 },signal,progress));
}
