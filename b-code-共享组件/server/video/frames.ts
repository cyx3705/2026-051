import {availableParallelism,freemem} from 'node:os';
import {openTransfer} from './transfer.js';
import type {ServerResponse} from 'node:http';
import type {VideoSize} from './encoder.js';

export interface CanvasExport extends VideoSize {
 duration:number;
 startFrame?:number;
 independentFrames?:boolean;
 origin:string;
}
interface Batch extends VideoSize {
 index:number;stride:number;count:number;url:string;startFrame:number;depth:number;
 profiles?:VideoEncoderConfig[];
}

// Hardware limits refer to encoder throughput. Offline frames can use a
// slower encoder clock. FFmpeg sets the actual playback clock at mux time.
function avcProfiles({width,height,fps}:VideoSize):VideoEncoderConfig[]{
 return Array.from(new Set([fps,Math.min(fps,30)]),rate=>({
  codec:'avc1.640033',width,height,framerate:rate,
  bitrate:Math.round(width*height*rate*.28),hardwareAcceleration:'prefer-hardware',
  bitrateMode:'variable',latencyMode:'quality',avc:{format:'annexb'},
 }));
}

// Begin device discovery while the caller loads its scene. This creates no
// encoder and the real export still checks support in the original order.
export function warmCanvasEncoder(page:{evaluate(fn:(config:VideoEncoderConfig)=>void,arg:VideoEncoderConfig):Promise<void>},size:VideoSize){
 return page.evaluate(config=>{
  if(typeof VideoEncoder!=='undefined')void VideoEncoder.isConfigSupported(config).catch(()=>{});
 },avcProfiles(size)[0]);
}

// Serialized into one page. Keep temporal prediction in presentation order,
// and only move compressed access units across the browser boundary.
async function renderAvc({width,height,fps,count,startFrame,url,depth,profiles}:Batch){
 const api=(window as unknown as {nomosRender:{renderAt(t:number):Promise<void>}}).nomosRender;
 const unavailable=(message:string)=>Error('NOMOS_AVC_UNAVAILABLE: '+message);
 if(typeof VideoEncoder==='undefined'||typeof VideoFrame==='undefined')throw unavailable('WebCodecs');
 let config:VideoEncoderConfig|undefined;
 for(const candidate of profiles!){
  if(await VideoEncoder.isConfigSupported(candidate).then(r=>r.supported,()=>false)){
   config=candidate;break;
  }
 }
 if(!config)throw unavailable('H.264');
 const timestamp=(i:number)=>Math.round(1e6*i/config!.framerate!);
 let failure:Error|undefined,received=0,sent=0;
 let sending=Promise.resolve();
 const encoder=new VideoEncoder({
  error:e=>{failure=unavailable(e.message);},
  output(chunk){
   if(failure)return;
   const i=received++;
   if(chunk.timestamp!==timestamp(i)||i>=count||(!i&&chunk.type!=='key')){
    failure=unavailable('编码帧顺序异常');return;
   }
   const bytes=new Uint8Array(chunk.byteLength);
   chunk.copyTo(bytes);
   sending=sending.then(async()=>{
    if(failure)return;
    const response=await fetch(url+i,{method:'POST',body:new Blob([bytes])});
    if(!response.ok)throw Error('视频帧传输失败 '+response.status);
    sent++;
   }).catch(e=>{failure=e;});
  },
 });
 try{
  try{encoder.configure(config);}catch(e){throw unavailable(String(e));}
  for(let i=0;i<count;i++){
   if(failure)throw failure;
   await api.renderAt((startFrame+i)/fps);
   const surface=document.querySelector<HTMLCanvasElement>('#renderSurface');
   if(!surface||surface.width!==width||surface.height!==height||surface.getContext('2d')?.isContextLost())
    throw Error('视频画布不可用或尺寸不符');
   const frame=new VideoFrame(surface,{timestamp:timestamp(i),duration:timestamp(i+1)-timestamp(i)});
   try{encoder.encode(frame,{keyFrame:i%(2*fps)===0});}
   catch(e){throw unavailable(String(e));}
   finally{frame.close();}
   while(!failure&&encoder.encodeQueueSize>=depth)await new Promise(resolve=>setTimeout(resolve,2));
   if(received-sent>=depth)await sending;
  }
  try{await encoder.flush();}catch(e){throw failure??unavailable(String(e));}
  await sending;
  if(failure)throw failure;
  if(received!==count)throw unavailable('编码帧数不完整');
 }finally{if(encoder.state!=='closed')encoder.close();}
}
export interface FramePage {
 evaluate(fn:(batch:Batch)=>Promise<void>,args:Batch):Promise<void>;
}
export type PageRunner=(signal:AbortSignal,render:(page:FramePage)=>Promise<void>)=>Promise<void>;

export function independentWorkers(cores=availableParallelism(),freeBytes=freemem(),pixels=0){
 // At 1440p each page holds a complete atlas, chapter surfaces and a GPU
 // process. Keep the encoder's lookahead and frame buffers out of that budget.
 const large=pixels>=2560*1440;
 const lanes=Math.floor((freeBytes/1024**3-(large?2:0))/(large?6:4));
 return Math.max(1,Math.min(3,Math.floor(cores/4),lanes));
}

export function frameCount({fps,duration,width,height,startFrame=0}:CanvasExport){
 const count=Math.ceil(duration*fps-1e-8);
 if(!Number.isSafeInteger(count)||count<1||!Number.isFinite(fps)||fps<=0||!Number.isSafeInteger(startFrame)||startFrame<0||
    ![width,height].every(n=>Number.isInteger(n)&&n>0&&n%2===0&&n<=16384))throw Error('视频帧参数无效');
 return count;
}

// Serialized into the render page. The bridge may create or replace the surface
// on the first render. Snapshot before advancing a stateful timeline.
async function renderBatch({index,stride,count,url,fps,startFrame,width,height,depth}:Batch){
 const api=(window as unknown as {nomosRender:{renderAt(t:number):Promise<void>|void}}).nomosRender;
 const queue:Promise<void>[]=[];
 const bytes=width*height*4;
 const pending=new Map<number,{resolve:()=>void;reject:(error:Error)=>void}>();
 let worker:Worker|undefined;
 let failure:Error|undefined;
 const snapshot=(surface:HTMLCanvasElement,i:number)=>new VideoFrame(surface,{timestamp:Math.round(1e6*i/fps)});

 // The browser can block synchronously inside copyTo. Transfer the immutable
 // snapshot before advancing the timeline, then read it away from the map.
 async function read(frame:VideoFrame,length:number){
  try{
   const rgba=new Uint8Array(length);
   const color=frame.colorSpace;
   if(frame.format==='RGBA'&&color.primaries==='bt709'&&color.transfer==='iec61966-2-1'&&
      color.matrix==='rgb'&&color.fullRange){
    await frame.copyTo(rgba);
   }else await frame.copyTo(rgba,{format:'RGBA',colorSpace:'srgb'});
   return rgba;
  }finally{frame.close();}
 }
 function fail(error:Error){
  failure=error;
  for(const job of pending.values())job.reject(error);
  pending.clear();
 }
 function offload(i:number,frame:VideoFrame){
  return new Promise<void>((resolve,reject)=>{
   pending.set(i,{resolve,reject});
   try{worker!.postMessage({i,frame,bytes},[frame]);}
   catch(error){frame.close();pending.delete(i);reject(error);}
  });
 }
 function identical(a:Uint8Array,b:Uint8ClampedArray){
  if(a.byteLength!==b.byteLength)return false;
  const left=new Uint32Array(a.buffer),right=new Uint32Array(b.buffer);
  for(let i=0;i<left.length;i++)if(left[i]!==right[i])return false;
  return true;
 }
 // Verify the full path, including the transfer, against a real canvas
 // read. Keep the serial path for browsers without workers or exact copies.
 async function start(surface:HTMLCanvasElement,reference:Uint8ClampedArray){
  if(typeof VideoFrame==='undefined')return false;
  if(typeof Worker!=='undefined'&&depth>1&&count>stride){
   const script=`const read=${read.toString()},url=${JSON.stringify(url)},send=${send.toString()};
    onmessage=async ({data:{frame,bytes,i}})=>{
     try{
      const pixels=await read(frame,bytes);
      if(i===${index})postMessage({i,pixels},[pixels.buffer]);
      else {await send(url,i,pixels);postMessage({i})}
     }catch(e){postMessage({i,error:String(e)})}
    }`;
   const src=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));
   try{
    worker=new Worker(src);
    worker.onerror=worker.onmessageerror=()=>fail(Error('视频回读线程异常'));
    worker.onmessage=({data:{i,pixels,error}})=>{
     const job=pending.get(i);
     if(!job)return;
     pending.delete(i);
     if(error)return job.reject(Error(error));
     if(i===index){
      if(identical(pixels,reference))job.resolve();
      else job.reject(Error('视频回读像素不匹配'));
     }else job.resolve();
    };
    await offload(index,snapshot(surface,index));
    return true;
   }catch{
    worker?.terminate();worker=undefined;failure=undefined;
   }finally{URL.revokeObjectURL(src);}
  }
  try{return identical(await read(snapshot(surface,index),bytes),reference);}
  catch{return false;}
 }
 let exact=false;
 try{
  for(let i=index;i<count;i+=stride){
   if(failure)throw failure;
   await api.renderAt((startFrame+i)/fps);
   const surface=document.querySelector<HTMLCanvasElement>('#renderSurface');
   const ctx=surface?.getContext('2d');
   if(!ctx||surface?.width!==width||surface.height!==height||ctx.isContextLost())throw Error('视频画布不可用或尺寸不符');
   if(i===index){
    const reference=ctx.getImageData(0,0,width,height).data;
    exact=await start(surface,reference);
    queue.push(send(url,i,reference));
   }else if(!exact){
    queue.push(send(url,i,ctx.getImageData(0,0,width,height).data));
   }else{
    const frame=snapshot(surface,i);
    queue.push(worker?offload(i,frame):read(frame,bytes).then(data=>send(url,i,data)));
   }
   void queue.at(-1)!.catch(()=>{});
   if(queue.length===depth)await queue.shift();
  }
  await Promise.all(queue);
 }finally{
  worker?.terminate();
  if(pending.size)fail(Error('视频回读已取消'));
 }
 async function send(url:string,i:number,pixels:BlobPart){
  // A Blob keeps multi-megabyte request bodies out of browser automation events.
  const res=await fetch(url+i,{method:'POST',body:new Blob([pixels])});
  if(!res.ok)throw Error('视频帧传输失败 '+res.status);
 }
}

// Local binary transport only. Acknowledge frames after consumption to bound
// both Chromium uploads and out-of-order buffers even when one lane stalls.
export async function streamCanvasFrames(options:CanvasExport,signal:AbortSignal,
 write:(frame:Buffer)=>Promise<void>,run:PageRunner,format:'rgba'|'annexb'='rgba'){
 signal.throwIfAborted();
 const {fps,width,height,startFrame=0}=options,count=frameCount(options);
 const avc=format==='annexb';
 const stride=!avc&&options.independentFrames?Math.min(count,independentWorkers(undefined,undefined,width*height)):1;
 const size=width*height*4;
 const depth=Math.max(1,Math.min(avc?8:stride===1&&!options.independentFrames?6:3,Math.floor((144*1024**2)/(stride*size))));
 const origin=new URL(options.origin).origin,prefix='/';
 const stop=new AbortController(),active=AbortSignal.any([signal,stop.signal]);
 const pending=new Map<number,{data:Buffer;res:ServerResponse}>();
 const accepting=new Set<number>();
 let next=0,writing=false;
 async function drain(){
  if(writing)return;
  writing=true;
  try{
   while(pending.has(next)){
    active.throwIfAborted();
    const {data,res}=pending.get(next)!;
    await write(data);
    pending.delete(next++);
    res.writeHead(204,{'Access-Control-Allow-Origin':origin});res.end();
   }
  }finally{writing=false;}
 }
 const stream=await openTransfer(async(req,res)=>{
  const id=Number(req.url?.slice(prefix.length));
  if(req.method!=='POST'||req.headers.origin!==origin||req.url!==prefix+id||
    !Number.isInteger(id)||id<next||id>=Math.min(next+depth*stride,count)){
   res.writeHead(403);res.end();return;
  }
  try{
   if(accepting.has(id)||pending.has(id))throw Error('视频帧重复');
   const length=Number(req.headers['content-length']);
   if(!Number.isSafeInteger(length)||length<=0||length>size||(!avc&&length!==size))throw Error('RGBA 帧长度不符');
   accepting.add(id);
   const data=Buffer.allocUnsafe(length);
   let bytes=0;
   for await(const part of req){
    if(bytes+part.length>length)throw Error('视频帧过大');
    part.copy(data,bytes);bytes+=part.length;
   }
   if(bytes!==length)throw Error('视频帧不完整');
   pending.set(id,{data,res});accepting.delete(id);
   await drain();
  }catch(error){stop.abort(error);res.destroy();}
 });
 const abort=()=>{stream.close();};
 active.addEventListener('abort',abort,{once:true});
 const jobs:Promise<void>[]=[];
 try{
  active.throwIfAborted();
  const url=stream.url+prefix;
  for(let index=0;index<stride;index++){
   jobs.push(run(active,async page=>page.evaluate(avc?renderAvc:renderBatch,
    {index,stride,count,url,fps,startFrame,width,height,depth,profiles:avc?avcProfiles(options):undefined})));
  }
  await Promise.all(jobs);
  active.throwIfAborted();
  if(next!==count)throw Error('视频帧数不完整');
 }catch(error){throw active.reason??error;}
 finally{
  stop.abort();
  active.removeEventListener('abort',abort);
  stream.close();
  await Promise.allSettled(jobs);
 }
}
