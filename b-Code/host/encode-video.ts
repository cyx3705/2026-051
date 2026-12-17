import {chromium,type Page} from 'playwright';
import {withRenderPage,exportCanvasVideo,warmCanvasEncoder,type PageOptions,type MovieOptions} from '../../../2026-052-NomosCore/b-code-共享组件/server/video-export.js';
import {EXPORTS,NOMOS_RENDER_URL} from '../src/paths.js';

type View=Omit<PageOptions,'origin'|'vulkan'>&{photoGraphics?:boolean};
type FilmOptions=View&Omit<MovieOptions,'origin'|'outputDir'>&{
 outputDir?:string;
 prepare(page:Page):Promise<void>;
};

export function withVideoPage<T>({width,height,path,photoGraphics,appearance}:View,signal:AbortSignal,work:(page:Page)=>Promise<T>){
 return withRenderPage<Page,T>({origin:NOMOS_RENDER_URL,width,height,path,appearance,vulkan:photoGraphics},
  signal,settings=>chromium.launch(settings),work);
}

export function encodeVideo(options:FilmOptions,signal:AbortSignal,progress:(fraction:number)=>void){
 let warm=options.preferHardwareH264&&options.independentFrames;
 return exportCanvasVideo({...options,origin:NOMOS_RENDER_URL,outputDir:options.outputDir??EXPORTS},signal,progress,
  (active,render)=>withVideoPage(options,active,async page=>{
   if(warm){
    warm=false;
    await warmCanvasEncoder(page,options);
   }
   await options.prepare(page);
   await render(page);
  }));
}
