import type {VideoRenderAPI} from '../src/engine-types.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {NOMOS_RENDER_URL} from '../src/paths.js';
import {readWestwardProject} from './video-mode.js';
import {withVideoPage} from './encode-video.js';
import {writeCovers} from './film-cover.js';

// Render the actual opening frame in both formats. No stored JPEG is required
// to play the movie, and the cover cannot age independently of the animation.
export async function generateWestwardCovers(dir:string,signal:AbortSignal){
 const [project,appearance]=await Promise.all([readWestwardProject(),readRenderAppearance(NOMOS_RENDER_URL,signal)]);
 const {payload:t}=project;
 t.opening={...t.opening,enabled:true,cover:'westward'};
 const images=await withVideoPage({width:1920,height:1080,path:'/?render=1&mode=historical-map',appearance},signal,
  page=>page.evaluate(async({project,appearance})=>{
   const api=(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender;
   const images:string[]=[];
   for(const width of [1920,1440]){
    const config={width,height:1080,...appearance,landView:'off',exportFrames:{first:0,end:1}};
    await api.loadVideoProject(project,config);
    await api.renderAt(0);
    const surface=document.getElementById('renderSurface') as HTMLCanvasElement;
    if(surface.width!==width||surface.height!==config.height)throw Error('封面画幅不匹配');
    images.push(surface.toDataURL('image/jpeg',.97).split(',')[1]);
   }
   return images;
  },{project,appearance}));
 return writeCovers(dir,images,signal);
}
