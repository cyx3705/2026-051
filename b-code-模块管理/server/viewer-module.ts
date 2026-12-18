import {randomUUID} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {HostTool,ModuleManager} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {VIEWER_ACTIONS} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {blendLimits} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';
import {mapStyles} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';
import {controls} from '../../b-code-共享组件/contracts/viewer-controls.js';
import {commandOwner,checkCommand,commandSchema,managementTool,viewerTool} from '../../b-code-共享组件/contracts/viewer-tools.js';

const reply=(value:unknown)=>({content:[{type:'text',text:JSON.stringify(value)}]});
type Client={res:ServerResponse;token:string};
type Request={client:Client;finish:(value:unknown,error?:string)=>void};
export function activate({modules,id}:{modules:ModuleManager;id:string}){
 const clients=new Map<string,Client>(),requests=new Map<string,Request>();
 function disconnect(key:string,client:Client){
  if(clients.get(key)===client)clients.delete(key);
  for(const req of requests.values())if(req.client===client)req.finish(null,'地图窗口已断开');
  client.res.end();
 }
 function dispatch(viewer:unknown,command:unknown,signal?:AbortSignal){
  const key=typeof viewer==='string'?viewer:clients.size===1?[...clients.keys()][0]:undefined;
  const client=key&&clients.get(key);
  if(!client)throw Error('请先打开地图，使用 list 查询并指定 viewer 窗口编号');
  signal?.throwIfAborted();
  return new Promise<unknown>((resolve,reject)=>{
   const request=randomUUID();
   const abort=()=>finish(null,'已取消等待地图回执');
   const timer=setTimeout(()=>finish(null,'等待地图回执超时'),120000);
   function finish(value:unknown,error?:string){
    clearTimeout(timer);requests.delete(request);signal?.removeEventListener('abort',abort);
    if(error)reject(Error(error));else resolve(reply(value));
   }
   requests.set(request,{client,finish});
   signal?.addEventListener('abort',abort,{once:true});
   client.res.write('data: '+JSON.stringify({request,command})+'\n\n');
  });
 }
 return {
  tools:[{
   definition:{name:managementTool,description:'列出已安装模块，id 指定一级模块，可附带 component 指定其内部组件。启停一级模块保留组件开关。影响此宿主所有窗口，忙碌时等待工作结束再切换。',inputSchema:{
    type:'object',required:['action'],properties:{action:{enum:['list','enable','disable']},id:{type:'string'},component:{type:'string',minLength:1}}}},
   async call({action,id:target,component}){
    if(action==='list')return reply(modules.list());
    if(typeof target!=='string'||(action!=='enable'&&action!=='disable'))throw Error('请指定 action 和模块 id');
    if(component!==undefined&&typeof component!=='string')throw Error('请指定组件编号');
    await modules.set(target,action==='enable',component);
    return reply({id:target,component,enabled:action==='enable',pending:true});
   }
  },{
   definition:{name:viewerTool,description:'操作当前地图。list 查询窗口，describe 查看控件，status 读取地图，execute 执行图层、年份、投影、风格、混合或视角命令。多窗口需指定 viewer。',inputSchema:{
    type:'object',required:['action'],properties:{action:{enum:['list','describe','status','execute']},viewer:{type:'string'},command:commandSchema}}},
   async call({action,viewer,command},_,signal){
    if(action==='list')return reply([...clients.keys()]);
    if(action==='describe')return reply({controls,mapStyles,actions:VIEWER_ACTIONS,blendLimits,commandSchema});
    if(action==='status')return dispatch(viewer,null,signal);
    if(action==='execute'){
     const cmd=checkCommand(command),owner=commandOwner(cmd);
     if(owner&&!modules.list().flatMap(m=>[m,...(m.components??[])]).some(m=>m.id===owner&&m.mounted))throw Error('模块未启用 '+owner);
     return dispatch(viewer,cmd,signal);
    }
    throw Error('未知地图操作');
   }
  }] satisfies HostTool[],
  async handle(req:IncomingMessage,res:ServerResponse,url:URL){
   if(req.method==='GET'&&url.pathname==='/connect'){
    const key=randomUUID(),client={res,token:randomUUID()};
    clients.set(key,client);
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
    res.write('event: ready\ndata: '+JSON.stringify({viewer:key,token:client.token})+'\n\n');
    res.once('close',()=>disconnect(key,client));
    return;
   }
   if(req.method==='POST'&&url.pathname==='/receipt'){
    const request=requests.get(url.searchParams.get('request')??'');
    if(!request||req.headers['x-nomos-window']!==request.client.token){res.writeHead(403).end();return;}
    let body='';
    req.setEncoding('utf8');
    for await(const chunk of req){body+=chunk;if(body.length>1048576)throw Error('地图回执过大');}
    const result=JSON.parse(body);
    // Older open windows still report their loaded viewer components as "modules".
    const value=result.value;
    if(Array.isArray(value?.components??value?.modules)){
     value.components??=value.modules;
     value.modules=modules.list().filter(m=>m.mounted).map(m=>m.id);
    }
    request.finish(value,result.error);
    res.writeHead(204).end();return;
   }
   res.writeHead(404).end();
  },
  close(){for(const [key,client] of clients)disconnect(key,client);}
 };
};
