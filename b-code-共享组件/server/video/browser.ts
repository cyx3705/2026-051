import {renderPageUrl} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import type {MapAppearance} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/map-appearance.js';

export interface PageOptions {
 origin:string;path:string;appearance:MapAppearance;
 width:number;height:number;vulkan?:boolean;
}
export interface RenderPage {
 goto(url:string,options:{waitUntil:'domcontentloaded'}):Promise<{ok():boolean}|null>;
 waitForFunction(fn:()=>boolean,arg:undefined,options:{timeout:number}):Promise<unknown>;
}
export interface BrowserDriver<P extends RenderPage>{
 newPage(options:{viewport:{width:number;height:number};deviceScaleFactor:number}):Promise<P>;
 close():Promise<void>;
}
export function graphicsArgs(vulkan=false){
 // Offline renderAt calls carry their own timestamps. Do not pace those
 // frames against the desktop monitor's refresh interval.
 const args=['--enable-webgl','--disable-software-rasterizer','--ignore-gpu-blocklist','--disable-frame-rate-limit','--disable-gpu-vsync'];
 if(vulkan&&process.platform==='win32')args.push('--use-gl=angle','--use-angle=vulkan');
 return args;
}
export async function loadRenderPage(page:RenderPage,{origin,path,appearance}:Pick<PageOptions,'origin'|'path'|'appearance'>){
 const response=await page.goto(renderPageUrl(origin,path,appearance),{waitUntil:'domcontentloaded'});
 if(!response?.ok())throw Error('无法打开视频渲染页');
 await page.waitForFunction(()=>!!(window as unknown as {nomosRender?:unknown}).nomosRender,undefined,{timeout:120000});
}

// The caller supplies its existing browser driver. The standalone map host
// requires neither a browser installation nor an automation dependency.
export async function withRenderPage<P extends RenderPage,T>(options:PageOptions,signal:AbortSignal,
 launch:(settings:{headless?:boolean;channel?:string;args:string[]})=>Promise<BrowserDriver<P>>,
 work:(page:P)=>Promise<T>){
 signal.throwIfAborted();
 const {width,height,vulkan}=options,args=graphicsArgs(vulkan);
 const browser=await launch(vulkan&&process.platform==='win32'?{headless:true,args}:{channel:'chromium',args});
 const close=()=>void browser.close().catch(()=>{});
 signal.addEventListener('abort',close,{once:true});
 try{
  signal.throwIfAborted();
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  await loadRenderPage(page,options);
  return await work(page);
 }finally{
  signal.removeEventListener('abort',close);
  await browser.close();
 }
}
