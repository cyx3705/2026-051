import {writeFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {encodeVideo} from '../../b-code-共享组件/media/host/encode-video.js';
import {withHistoryMusic} from '../../b-code-共享组件/media/host/music-clip.js';
import {withKindPrefix,type VideoForm} from '../../b-code-共享组件/media/contracts/video-form.js';
import {writeVideoForm} from '../../b-code-共享组件/media/host/video-folder.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {NOMOS_RENDER_URL,ROOT} from '../../b-code-共享组件/media/host/paths.js';
import type {VideoRenderAPI,FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';
import {parseHistoricalProject,westwardProjectPath,type HistoricalTimeline} from '../contracts/project.js';
import {historyExportRange} from '../contracts/history-opening.js';
import {resolveHistory} from './history-shots.js';
import {generateWestwardCovers} from './westward-cover.js';

type Player=Window & {nomosRender:VideoRenderAPI};
export function historyFeatureTitle(payload:Pick<HistoricalTimeline,'title'|'regionCountry'>){
 const base=payload.regionCountry?payload.title:`${payload.title}（历史推演）`;
 return withKindPrefix('history-feature',base,'历史正片');
}
export function historyVideoInfo(payload:HistoricalTimeline,track?:string,slice?:{eventId:string;seconds:number}):VideoForm{
 const ev=slice?payload.events?.find(e=>e.id===slice.eventId)?.title:undefined;
 const baseTitle=payload.regionCountry?payload.title:`${payload.title}（历史推演）`;
 const title=slice
  ?Array.from(ev?`${baseTitle}｜${ev}`:baseTitle).slice(0,80).join('')
  :historyFeatureTitle(payload);
 const trackName=track?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/,'').replace(/^[^-]+-/,'')||'';
 const tags=[...new Set(['Nomos','历史地图','历史地理','地图演化',...(payload.regionCountry?[payload.regionCountry]:[])].filter(t=>t&&Array.from(t).length<=20))].slice(0,10);
 const description=[
  `${payload.title}（${payload.startDate}—${payload.endDate}）历史疆界与事件演变动画。`,
  `地图制作与渲染用 Nomos Studio${trackName?`，配乐《${trackName}》`:''}。地名与边界参考 Natural Earth 等公开地理数据。`,
 ].join('\n\n').slice(0,2000);
 return {schemaVersion:1,kind:'history-feature',title,description,declaration:'',partition:'知识',tags};
}
export async function exportHistory(input:{project:unknown;view:FrameConfig;musicClipId?:string;slice?:{eventId:string;seconds:number};folder?:string},signal:AbortSignal,progress:(fraction:number)=>void){
 const project=parseHistoricalProject(input.project);
 const {payload}=project;
 const alignedFolder=input.folder&&!input.slice?resolve(input.folder):undefined;
 let name:string|undefined;
 if(alignedFolder){
  name=basename(alignedFolder);
  const expected=historyFeatureTitle(payload);
  if(name!==expected)throw Error(`项目目录名须与片名一致：期望「${expected}」，实际「${name}」`);
 }
 await resolveHistory(payload);
 const {resolution:[width,height],fps}=payload;
 const {duration,startFrame}=historyExportRange(payload,input.slice);
 const appearance=await readRenderAppearance(NOMOS_RENDER_URL,signal,input.view);
 return withHistoryMusic(input.musicClipId,startFrame/fps,signal,async music=>{
  const output=await encodeVideo({width,height,duration,fps,appearance,startFrame,music,path:'/?render=1&mode=historical-map',
   ...(alignedFolder&&name?{outputDir:alignedFolder,filename:name+'.mp4'}:{filename:'historical-map-'+Date.now()+'.mp4'}),
   prepare:page=>page.evaluate(({project,config})=>(window as unknown as Player).nomosRender.loadVideoProject(project,config),
     {project,config:{...input.view,...appearance,width,height,fps,exportFrames:{first:startFrame,end:startFrame+Math.ceil(duration*fps-1e-8)}}}),
  },signal,progress);
  const info=historyVideoInfo(payload,music?.track,input.slice);
  if(alignedFolder){
   await writeVideoForm(alignedFolder,info);
   if(resolve(alignedFolder,'project.json')===resolve(ROOT,westwardProjectPath)){
    await generateWestwardCovers(alignedFolder,signal);
   }
  }else{
   await writeFile(output.replace(/\.mp4$/i,'.video-info.json'),JSON.stringify(info,null,2));
  }
  return output;
 });
}
