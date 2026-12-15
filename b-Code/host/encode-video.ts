import {spawn} from 'node:child_process';
import {renderPageUrl} from '../../../2026-052-NomosCore/b-code-宿主/contracts/render-appearance.js';
import type {MapAppearance} from '../contracts/map-appearance.js';
import {once} from 'node:events';
import {streamPhotoFrames} from './film-frames.js';
import {mkdir,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium,type Page} from 'playwright';
import {EXPORTS,NOMOS_RENDER_URL} from '../src/paths.js';

interface FilmOptions {
 appearance:MapAppearance;
 width:number;height:number;duration:number;fps:number;
 path:string;filename:string;
 outputDir?:string;
 music?:{file:string;start:number};
 metadata?:{comment:string};
 frameFormat?:'jpeg'|'png';
 startFrame?:number;
 independentFrames?:boolean;
 photoGraphics?:boolean;
 prepare(page:Page):Promise<void>;
}
type Player=Window & {nomosRender:{renderAt(time:number):void|Promise<void>}};

export async function withVideoPage<T>({width,height,path,photoGraphics,appearance}:Pick<FilmOptions,'width'|'height'|'path'|'photoGraphics'|'appearance'>,signal:AbortSignal,work:(page:Page)=>Promise<T>){
 signal.throwIfAborted();
 // Match the Windows photo renderer for the masked country and its reference frames.
 const args=['--enable-webgl','--ignore-gpu-blocklist'];
 const browser=await chromium.launch(photoGraphics&&process.platform==='win32'
  ?{headless:true,args:[...args,'--use-gl=angle','--use-angle=vulkan']}
  :{channel:'chromium',args});
 const close=()=>void browser.close();
 signal.addEventListener('abort',close);
 try{
  signal.throwIfAborted();
  const page=await browser.newPage({viewport:{width,height}});
  const response=await page.goto(renderPageUrl(NOMOS_RENDER_URL,path,appearance),{waitUntil:'domcontentloaded'});
  if(!response?.ok())throw Error('无法打开视频渲染页');
  await page.waitForFunction(()=>!!(window as unknown as Player).nomosRender,undefined,{timeout:120000});
  return await work(page);
 }finally{
  signal.removeEventListener('abort',close);
  await browser.close();
 }
}

export async function encodeVideo(options:FilmOptions,signal:AbortSignal,progress:(fraction:number)=>void){
 const {duration,fps,filename,prepare,music}=options;
 signal.throwIfAborted();
 const outputDir=options.outputDir??EXPORTS;
 await mkdir(outputDir,{recursive:true});
 const output=join(outputDir,filename),tmp=output+'.part.mp4';
 try{
   signal.throwIfAborted();
   const format=options.frameFormat??'png';
   const encoder=spawn('ffmpeg',['-loglevel','error','-f','image2pipe','-framerate',String(fps),'-vcodec',format==='jpeg'?'mjpeg':'png','-i','-',
     ...(music?['-stream_loop','-1','-ss',String(music.start),'-i',music.file,'-map','0:v','-map','1:a:0','-t',String(duration),
       '-af','afade=t=in:d=1.5,afade=t=out:st='+(duration-2)+':d=2','-c:a','aac','-b:a','192k']:['-an']),
     '-c:v','libx264','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',
     ...(options.metadata?['-metadata',`comment=${options.metadata.comment}`]:[]),tmp],{windowsHide:true});
   let details='';
   encoder.stderr.on('data',b=>details=(details+b).slice(-2000));
   encoder.stdin.on('error',()=>{});
   const done=once(encoder,'close');void done.catch(()=>{});
   const stop=()=>{encoder.kill();};
   signal.addEventListener('abort',stop);
   try{
    const count=Math.ceil(duration*fps-1e-8);
    let completed=0;
    async function write(bytes:Buffer){
     signal.throwIfAborted();
     await new Promise<void>((resolve,reject)=>encoder.stdin.write(bytes,e=>e?reject(e):resolve()));
     if(++completed%Math.max(1,Math.floor(fps/4))===0)progress(completed/count);
    }
    if(options.independentFrames&&format==='jpeg')await streamPhotoFrames(options,signal,write,(active,render)=>withVideoPage(options,active,async page=>{
     await prepare(page);
     await render(page);
    }));
    else await withVideoPage(options,signal,async page=>{
     await prepare(page);
     for(let i=0;i<count;i++){
      signal.throwIfAborted();
      const frame=await page.evaluate(async ({time,format})=>{
       await (window as unknown as Player).nomosRender.renderAt(time);
       return document.querySelector<HTMLCanvasElement>('#renderSurface')!.toDataURL('image/'+format,.98).split(',')[1];
      },{time:(i+(options.startFrame??0))/fps,format});
      await write(Buffer.from(frame,'base64'));
     }
    });
    encoder.stdin.end();
    if((await done)[0]!==0)throw Error(details||'视频编码失败');
    signal.throwIfAborted();
    await rename(tmp,output);
    return output;
   }finally{
    signal.removeEventListener('abort',stop);
    encoder.kill();await done.catch(()=>{});
   }
 }finally{
  await rm(tmp,{force:true});
 }
}
