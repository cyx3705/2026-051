import type {VideoRenderAPI} from '../../b-code-共享组件/media/src/engine-types.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';
import type {parseHistoricalProject} from '../contracts/project.js';
import {withVideoPage} from '../../b-code-共享组件/media/host/encode-video.js';
import {writeCovers} from '../../b-code-拍照模式/host/film-cover.js';

// Render both ratios from the same script. Playback never loads the published JPEG.
export async function generateHistoryCovers(dir:string,source:ReturnType<typeof parseHistoricalProject>,signal:AbortSignal){
 const appearance=await readRenderAppearance(NOMOS_RENDER_URL,signal);
 const t=source.payload;
 const project={...source,payload:{...t,opening:{...t.opening,enabled:true}}};
 // On a fade-in opening the title is fully visible at the midpoint.
 const index=t.opening?.cover?0:Math.floor((t.opening?.duration??9)*t.fps/2);
 const images=await withVideoPage({width:1920,height:1080,path:'/?render=1&mode=historical-map',appearance},signal,
  page=>page.evaluate(async({project,appearance,index})=>{
   const api=(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender;
   const images:string[]=[];
   for(const width of [1920,1440]){
    const config={width,height:1080,...appearance,landView:'off',exportFrames:{first:index,end:index+1}};
    await api.loadVideoProject(project,config);
    await api.renderAt(index/project.payload.fps);
    const surface=document.getElementById('renderSurface') as HTMLCanvasElement;
    if(surface.width!==width||surface.height!==config.height)throw Error('封面画幅不匹配');
    images.push(surface.toDataURL('image/jpeg',.97).split(',')[1]);
   }
   return images;
  },{project,appearance,index}));
 return writeCovers(dir,images,signal);
}
