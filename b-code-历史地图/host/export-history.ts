import {writeFile} from 'node:fs/promises';
import {encodeVideo} from '../../b-code-共享组件/media/host/encode-video.js';
import {withHistoryMusic} from '../../b-code-共享组件/media/host/music-clip.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';
import type {VideoRenderAPI,FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';
import {parseHistoricalProject,type HistoricalTimeline} from '../contracts/project.js';
import {historyExportRange} from '../contracts/history-opening.js';
import {resolveHistory} from './history-shots.js';

type Player=Window & {nomosRender:VideoRenderAPI};
export function historyVideoInfo(payload:HistoricalTimeline,track?:string,slice?:{eventId:string;seconds:number}){
 const ev=slice?payload.events?.find(e=>e.id===slice.eventId)?.title:undefined;
 const baseTitle=payload.regionCountry?payload.title:`${payload.title}（历史推演）`;
 const rawTitle=ev?`${baseTitle}｜${ev}`:baseTitle;
 const title=Array.from(rawTitle).slice(0,80).join('');
 const trackName=track?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/,'').replace(/^[^-]+-/,'')||'';
 const tags=[...new Set(['Nomos','历史地图','历史地理','地图演化',...(payload.regionCountry?[payload.regionCountry]:[])].filter(t=>t&&Array.from(t).length<=20))].slice(0,10);
 const description=[
  `${payload.title}（${payload.startDate}—${payload.endDate}）历史疆界与事件演变动画。`,
  `地图制作与渲染用 Nomos Studio${trackName?`，配乐《${trackName}》`:''}。地名与边界参考 Natural Earth 等公开地理数据。`,
 ].join('\n\n').slice(0,2000);
 return {title,description,declaration:'',partition:'知识',tags};
}
export async function exportHistory(input:{project:unknown;view:FrameConfig;musicClipId?:string;slice?:{eventId:string;seconds:number}},signal:AbortSignal,progress:(fraction:number)=>void){
 const project=parseHistoricalProject(input.project);
 const {payload}=project;
 await resolveHistory(payload);
 const {resolution:[width,height],fps}=payload;
 const {duration,startFrame}=historyExportRange(payload,input.slice);
 const appearance=await readRenderAppearance(NOMOS_RENDER_URL,signal,input.view);
 return withHistoryMusic(input.musicClipId,startFrame/fps,signal,async music=>{
  const output=await encodeVideo({width,height,duration,fps,appearance,startFrame,music,path:'/?render=1&mode=historical-map',
   filename:'historical-map-'+Date.now()+'.mp4',
   prepare:page=>page.evaluate(({project,config})=>(window as unknown as Player).nomosRender.loadVideoProject(project,config),
     {project,config:{...input.view,...appearance,width,height,fps,exportFrames:{first:startFrame,end:startFrame+Math.ceil(duration*fps-1e-8)}}}),
  },signal,progress);
  await writeFile(output.replace(/\.mp4$/i,'.video-info.json'),JSON.stringify(historyVideoInfo(payload,music?.track,input.slice),null,2));
  return output;
 });
}
