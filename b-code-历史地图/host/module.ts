import {registerQueue} from '../../b-code-共享组件/media/host/render-queue.js';
import type {ActivateModule} from '../../../2026-052-NomosCore/b-code-图引擎/host/module-api.js';
import {createTransfers} from '../../b-code-共享组件/server/video/transfer.js';
import {historyExports} from './history-exports.js';
import {readHistoryPhoto} from './history-photo.js';
import {createHistoryTools} from './tool-module.js';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {bindRenderOrigin} from '../../b-code-共享组件/media/host/paths.js';
import { historicalEventsEndpoint, historyProjectsEndpoint, westwardProjectEndpoint } from '../contracts/project.js';
import { readHistoricalEventField } from './events.js';
async function body(req: IncomingMessage, limit = 1048576) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Error('Request body too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

function json(res:ServerResponse,status:number,value:unknown){
 res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(value));
}
export const activate:ActivateModule=({origin:url,id,signal,runtimeDir})=>{
 bindRenderOrigin(url);
 const transfers=createTransfers(url,id,signal);
 const queue=historyExports(runtimeDir,signal,()=>occupied());
 const occupied=registerQueue(()=>queue.busy(),signal);
 const history=createHistoryTools(queue);
 return {
  busy:()=>queue.busy(),
  tools:history.tools.map(({definition,call})=>({definition,call:(args,modes)=>transfers.run(()=>call(args,modes))})),
  close(){queue.close();},
  async handle(req,res,u){
    if(await transfers.dispatch(req,res,u))return;
    return transfers.run(async()=>{
 try{
    const path=u.pathname;
    const photo=/^\/insets\/([a-z0-9-]+)\/([A-Za-z0-9_-]+)\.webp$/.exec(path);
    if(req.method==='GET'&&photo){
      const bytes=await readHistoryPhoto(photo[1],photo[2]);
      res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(bytes);
      return;
    }
    if(req.method==='GET'&&path===historyProjectsEndpoint){
      const id=u.searchParams.get('id');
      json(res,200,id===null?(await history.invoke('listProjects') as any).projects:(await history.invoke('openProject',{id}) as any).project);
      return;
    }
    if(req.method==='POST'&&(path===historyProjectsEndpoint||path===westwardProjectEndpoint)){
      const input=await body(req,16*1024*1024);
      if(res.destroyed)return;
      if(occupied()){json(res,409,{error:'已有视频或图片正在导出'});return;}
      const job=queue.start(input,progress=>{
       if(!res.destroyed)res.write(JSON.stringify({progress})+'\n');
      });
      res.once('close',()=>{if(!res.writableEnded)job.controller.abort();});
      res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'});
      res.flushHeaders();
      await job.done;
      if(!res.destroyed)res.end(JSON.stringify({output:job.task.output,error:job.task.error})+'\n');
      return;
    }
    if (req.method==="GET" &&(path===westwardProjectEndpoint||path===historicalEventsEndpoint)) {
      const value = path === westwardProjectEndpoint ? (await history.invoke('westwardProject') as any).project : await readHistoricalEventField();
      json(res, 200, value);
      return;
    }
    json(res,404,{error:'Unknown route'});
 }catch(error){
  if(!res.headersSent)json(res,400,{error:(error as Error).message});else res.destroy();
 }
    });
  }
 };
};

