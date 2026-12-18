import type {IncomingMessage,ServerResponse} from 'node:http';
import {randomUUID} from 'node:crypto';
import type {AtlasRequest} from '../contracts/territory-topology.js';
import {interactions,type Interaction} from '../contracts/interaction-tools.js';
import type {BattleInteractions} from './interactions.js';
import {CudaSession,solverMode} from './cuda-session.js';

interface BattleHttpOptions {
 url:string;
 port:number;
 runtime:BattleInteractions;
 invoke(operation:Interaction,command:object,signal:AbortSignal):Promise<unknown>;
 body(req:IncomingMessage,limit:number):Promise<any>;
 json(res:ServerResponse,status:number,value:unknown):void;
}

const getPaths=new Set(['/frontline-solver.js','/live/state','/live/map',
 '/live/geometry','/live/events']);
const legacy=new Map<string,Interaction>([
 ['/live/edit',interactions.live],['/arbitration',interactions.arbitration],['/political-event',interactions.political],
]);

export function createBattleHttp({url,port,runtime:{live,atlasBytes},invoke,body,json}:BattleHttpOptions){
 const frontSolver=solverMode();
 const sessions=new Map<string,CudaSession>();
 return {
  matches(method:string|undefined,path:string){
   if(path==='/frontline-session'||path.startsWith('/frontline-session/'))return true;
   return method==='GET'?getPaths.has(path):method==='POST'&&(legacy.has(path)||path==='/territory-atlas');
  },
  health(){return {frontSolver,frontlineSessions:sessions.size,frontlineStats:Array.from(sessions.values(),session=>session.stats)};},
  close(){
   for(const session of sessions.values())session.close();
   sessions.clear();
  },
  async handle(req:IncomingMessage,res:ServerResponse,u:URL){
   const path=u.pathname;
   if(path==='/frontline-solver.js'){
    res.writeHead(307,{Location:frontSolver==='cpu'?'/modes/battle/frontline-worker.js':'/modes/battle/frontline-export-worker.js?audit='+Number(frontSolver==='audit')});res.end();return;
   }
   if(path==='/frontline-session'||path.startsWith('/frontline-session/')){
    const localHost=req.headers.host;
    if(req.method!=='POST'||(localHost!=='127.0.0.1:'+port&&localHost!=='localhost:'+port)||req.headers.origin!=='http://'+localHost){json(res,403,{error:'Local same-origin POST required'});return;}
    if(path==='/frontline-session'){
     if(req.headers['x-nomos-worker']!=='1'||frontSolver==='cpu'){json(res,400,{error:'CUDA session unavailable'});return;}
     const id=randomUUID(),session=new CudaSession(url,frontSolver==='audit');
     sessions.set(id,session);
     res.on('close',()=>{sessions.delete(id);session.close();});
     res.writeHead(200,{Location:'/modes/battle/api'+path+'/'+id,'Content-Type':'application/octet-stream'});
     res.write('1');return;
    }
    const session=sessions.get(path.slice('/frontline-session/'.length));
    if(!session){json(res,404,{error:'CUDA session closed'});return;}
    await session.handle(req,res);return;
   }
   if(path==='/live/state'){json(res,200,live.state);return;}
   if(path==='/live/map'){
    const history=u.searchParams.get('history'),session=u.searchParams.get('session');
    live.sendMap(res,history,session);
    return;
   }
   if(path==='/live/geometry'){
    if(u.searchParams.get('id')!==String(live.currentGeometryId)||u.searchParams.get('session')!==live.state.session){json(res,409,{error:'地图已更新'});return;}
    res.setHeader('Content-Type','application/json');res.end(live.terrain);return;
   }
   if(path==='/live/events'){live.subscribe(res,u.searchParams.get('view')!=='entry');return;}
   const operation=legacy.get(path);
   if(operation){
    const edit=operation===interactions.live;
    if(req.headers.origin&&req.headers.origin!==url||edit&&!req.headers['content-type']?.startsWith('application/json')){
     json(res,403,{error:'Same-origin JSON required'});return;
    }
    const abort=new AbortController();
    const disconnect=()=>abort.abort();
    res.once('close',disconnect);
    try{
     const result=await invoke(operation,await body(req,edit?65536:64*1024*1024),abort.signal);
     if(!res.destroyed)json(res,200,result);
    }catch(e){if(!res.destroyed&&!res.headersSent)json(res,edit?409:400,{error:(e as Error).message});}
    finally{res.off('close',disconnect);}
    return;
   }
   if(path==='/territory-atlas'){
    if(req.headers.origin&&req.headers.origin!==url)throw Error('Origin mismatch');
    const spec=await body(req,64*1024*1024) as AtlasRequest;
    if(!Array.isArray(spec.codes)||!spec.codes.every(c=>/^[A-Z]{3}$/.test(c))||
       !Array.isArray(spec.layers)||!spec.layers.every(l=>/^[A-Z]{3}-[12]$/.test(l)&&spec.codes.includes(l.slice(0,3))))throw Error('无效的拓扑索引范围');
    const bytes=await atlasBytes(spec);
    res.writeHead(200,{'Content-Type':'application/json'});res.end(bytes);return;
   }

  }
 };
}
