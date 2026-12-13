import {availableParallelism,freemem} from 'node:os';
import {randomUUID} from 'node:crypto';
import {createServer,type ServerResponse} from 'node:http';
import {once} from 'node:events';
import type {Page} from 'playwright';
import {NOMOS_RENDER_URL} from '../src/paths.js';

type Player=Window & {nomosRender:{renderAt(time:number):void|Promise<void>}};
type PageRunner=(signal:AbortSignal,render:(page:Page)=>Promise<void>)=>Promise<void>;

// The photo camera and exposure are deterministic functions of frame number.
// Each page can render its own stride. Keep history on its sequential player.
export function photoWorkers(cores=availableParallelism(),freeBytes=freemem()){
 return Math.max(1,Math.min(3,Math.floor(cores/4),Math.floor(freeBytes/(4*1024**3))));
}

export async function streamPhotoFrames(options:{fps:number;duration:number;width:number;height:number},
 signal:AbortSignal,write:(frame:Buffer)=>Promise<void>,run:PageRunner){
 const {fps,duration}=options,count=Math.ceil(duration*fps);
 const stride=Math.min(count,photoWorkers());
 const origin=new URL(NOMOS_RENDER_URL).origin;
 const prefix='/'+randomUUID()+'/';
 const stop=new AbortController(),active=AbortSignal.any([signal,stop.signal]);
 const pending=new Map<number,{data:Buffer;res:ServerResponse}>();
 let next=0,writing=false;
 // Acknowledge only after the encoder consumes the frame. Even a stalled
 // first frame therefore retains at most three JPEGs per page.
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
 // A private loopback stream avoids serialising 1440p frames as base64
 // strings through the browser automation protocol.
 const server=createServer(async(req,res)=>{
  const id=Number(req.url?.slice(prefix.length));
  if(req.method!=='POST'||req.headers.origin!==origin||req.url!==prefix+id||
    !Number.isInteger(id)||id<next||id>=Math.min(next+3*stride,count)){
   res.writeHead(403);res.end();return;
  }
  try{
   const chunks:Buffer[]=[];
   let bytes=0;
   for await(const chunk of req){
    bytes+=chunk.length;
    if(bytes>options.width*options.height*5)throw Error('视频帧过大');
    chunks.push(chunk);
   }
   const data=Buffer.concat(chunks);
   if(id<next||pending.has(id)||data.length<4||data.readUInt16BE(0)!==0xffd8||data.readUInt16BE(bytes-2)!==0xffd9)
    throw Error('视频帧重复或 JPEG 不完整');
   pending.set(id,{data,res});
   await drain();
  }catch(error){stop.abort(error);res.destroy();}
 });
 try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error('无法建立本地视频流');
  const url='http://127.0.0.1:'+address.port+prefix;
  await Promise.all(Array.from({length:stride},(_,index)=>run(active,async page=>{
   await page.evaluate(async ({index,stride,fps,count,url})=>{
    const canvas=document.querySelector<HTMLCanvasElement>('#renderSurface')!;
    const queue:Promise<void>[]=[];
    function send(i:number){
     return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('JPEG 编码失败')),'image/jpeg',.98))
      .then(blob=>fetch(url+i,{method:'POST',body:blob,headers:{'Content-Type':'text/plain'}}))
      .then(res=>{if(!res.ok)throw Error('视频帧传输失败 '+res.status);});
    }
    for(let i=index;i<count;i+=stride){
     await (window as unknown as Player).nomosRender.renderAt(i/fps);
     const task=send(i);
     void task.catch(()=>{});
     queue.push(task);
     if(queue.length===3)await queue.shift();
    }
    await Promise.all(queue);
   },{index,stride,fps,count,url});
  })));
  if(next!==count)throw Error('视频帧数不完整');
 }catch(error){throw active.reason??error;}
 finally{
  stop.abort();
  server.close();server.closeAllConnections();
 }
}
