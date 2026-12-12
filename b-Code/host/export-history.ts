import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {EXPORTS,NOMOS_RENDER_URL} from '../src/paths.js';
import type {VideoRenderAPI,FrameConfig} from '../src/engine-types.js';
import {historicalTimelineEvents,parseHistoricalProject} from '../contracts/project.js';
import {readHistoricalEventField} from './events.js';

type Player=Window & {nomosRender:VideoRenderAPI};
export async function exportHistory(input:{project:unknown;view:FrameConfig},signal:AbortSignal,progress:(fraction:number)=>void){
 const project=parseHistoricalProject(input.project);
 const {payload}=project;
 const {resolution:[width,height],duration,fps}=payload;
 if(!payload.events)payload.events=historicalTimelineEvents(payload,(await readHistoricalEventField()).events);
 await mkdir(EXPORTS,{recursive:true});
 const output=join(EXPORTS,'historical-map-'+Date.now()+'.mp4'),tmp=output+'.part.mp4';
 const browser=await chromium.launch({channel:'chromium',args:['--enable-webgl','--ignore-gpu-blocklist']});
 const close=()=>void browser.close();
 signal.addEventListener('abort',close);
 try{
  signal.throwIfAborted();
  const page=await browser.newPage({viewport:{width,height}});
  await page.goto(NOMOS_RENDER_URL+'/?render=1&mode=historical-map',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!(window as unknown as Player).nomosRender,undefined,{timeout:120000});
  await page.evaluate(({project,config})=>(window as unknown as Player).nomosRender.loadVideoProject(project,config),
    {project,config:{...input.view,width,height,fps}});
  const encoder=spawn('ffmpeg',['-loglevel','error','-f','image2pipe','-framerate',String(fps),'-vcodec','png','-i','-',
    '-an','-c:v','libx264','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',tmp],{windowsHide:true});
  let details='';
  encoder.stderr.on('data',b=>details=(details+b).slice(-2000));
  encoder.stdin.on('error',()=>{});
  const done=once(encoder,'close');void done.catch(()=>{});
  try{
   const count=Math.ceil(duration*fps);
   for(let i=0;i<count;i++){
    signal.throwIfAborted();
    const png=await page.evaluate(async time=>{
     await (window as unknown as Player).nomosRender.renderAt(time);
     return document.querySelector<HTMLCanvasElement>('#renderSurface')!.toDataURL().split(',')[1];
    },i/fps);
    await new Promise<void>((resolve,reject)=>encoder.stdin.write(Buffer.from(png,'base64'),e=>e?reject(e):resolve()));
    if(i%fps===0)progress(i/count);
   }
   encoder.stdin.end();
   if((await done)[0]!==0)throw Error(details||'视频编码失败');
   await rename(tmp,output);
   return output;
  }finally{encoder.kill();await done.catch(()=>{});}
 }finally{
  signal.removeEventListener('abort',close);
  await browser.close();
  await rm(tmp,{force:true});
 }
}
