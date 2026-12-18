import type {StillFrameConfig} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {renderPageUrl} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import type {PhotoEdit} from '../contracts/country-photo.js';
import type {PhotoPlan} from '../src/photo-plan.js';

type ViewportFrame=StillFrameConfig&{photoDate?:string;photoEdits?:PhotoEdit[];customNames?:Record<string,string>;bearing?:number};
type StillWindow=Window&{nomosRender?:{
 renderAt(time:number,frame:ViewportFrame):Promise<HTMLCanvasElement>;
 renderPhoto(plan:PhotoPlan):Promise<HTMLCanvasElement>;
}};

// The still renderer resizes its WebGL surfaces and changes its city roster.
// Keep it separate from the interactive map, including during a pending download.
export async function viewportPng(input:ViewportFrame|PhotoPlan,lifetime:AbortSignal){
 const frame='strips' in input?input.config:input;
 const signal=AbortSignal.any([lifetime,AbortSignal.timeout(300_000)]);
 signal.throwIfAborted();
 const child=document.createElement('iframe');
 child.src=renderPageUrl(location.origin,'/?render=1&mode=country-photo&still=1',frame);
 child.style.cssText='position:fixed;visibility:hidden;pointer-events:none;border:0';
 child.width=String('strips' in input?input.strips[0].frame.width:frame.width);
 child.height=String(frame.height);
 child.setAttribute('aria-hidden','true');
 const render=async()=>{
  const win=child.contentWindow as StillWindow;
  const startup=AbortSignal.timeout(60_000);
  while(!win.nomosRender){
   signal.throwIfAborted();
   if(startup.aborted)throw Error('地图渲染页面启动超时');
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  const canvas='strips' in input?await win.nomosRender.renderPhoto(input):await win.nomosRender.renderAt(0,input);
  if(canvas?.width!==frame.width||canvas.height!==frame.height)throw Error('输出画幅不匹配');
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>
   blob?resolve(blob):reject(Error('无法编码为 PNG')),'image/png'));
 };
 let abort!:()=>void;
 const cancelled=new Promise<never>((_,reject)=>{
  abort=()=>reject(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
 });
 document.body.append(child);
 try{return await Promise.race([render(),cancelled]);}
 finally{signal.removeEventListener('abort',abort);child.remove();}
}
