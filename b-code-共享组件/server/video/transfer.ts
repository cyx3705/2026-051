import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';

type Handler=(req:IncomingMessage,res:ServerResponse)=>Promise<void>;
type Stream={url:string;close():void};
type Open=(handler:Handler)=>Stream;
const scope=new AsyncLocalStorage<Open>();

/** Per-module, opaque same-origin streams. Concurrent jobs never share a route. */
export function createTransfers(origin:string,id:string,signal:AbortSignal){
 const prefix='/modes/'+id+'/api';
 const routes=new Map<string,{handle:Handler;close():void}>();
 const open:Open=handler=>{
  signal.throwIfAborted();
  const path='/transfer/'+randomUUID();
  const active=new Set<ServerResponse>();
  function close(){
   routes.delete(path);
   for(const res of active)res.destroy();
   active.clear();
  }
  routes.set(path,{close,async handle(req,res){
   active.add(res);
   res.once('close',()=>active.delete(res));
   // The handlers operate on a path relative to this transfer.
   req.url=req.url!.slice(prefix.length+path.length)||'/';
   await handler(req,res);
  }});
  return {url:origin+prefix+path,close};
 };
 signal.addEventListener('abort',()=>{for(const stream of routes.values())stream.close();},{once:true});
 return {
  run<T>(fn:()=>T){return scope.run(open,fn);},
  async dispatch(req:IncomingMessage,res:ServerResponse,url:URL){
   if(!url.pathname.startsWith('/transfer/'))return false;
   const route=routes.get(url.pathname.split('/').slice(0,3).join('/'));
   if(!route||req.headers.origin&&req.headers.origin!==origin){res.writeHead(403);res.end();}
   else await route.handle(req,res);
   return true;
  }
 };
}

// Preserve the embedded video SDK for callers outside a running Nomos host.
export async function openTransfer(handler:Handler):Promise<Stream>{
 const open=scope.getStore();
 if(open)return open(handler);
 const path='/'+randomUUID();
 const server=createServer((req,res)=>{
  if(!req.url?.startsWith(path)){res.writeHead(403);res.end();return;}
  req.url=req.url.slice(path.length)||'/';
  void handler(req,res).catch(()=>res.destroy());
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const addr=server.address();
 if(!addr||typeof addr==='string')throw Error('无法建立本地视频流');
 return {url:'http://127.0.0.1:'+addr.port+path,close(){server.close();server.closeAllConnections();}};
}
