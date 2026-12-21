/* Unified MCP surface for Nomos: exposes directing, compilation, cover generation, task tracking, and host health over both stdio and Streamable HTTP. */
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {summarizeTelemetry} from '../../video/host/telemetry-summary.js';
import battleModule,{type BattleToolContext} from '../../video/host/tool-module.js';
import hostModule from './host-tool-module.js';
import {toolRegistry} from './registered-tool-modules.js';
import {createHostMap} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/host-map.js';
import type {ToolContext,ToolModule} from '../contracts/tool-sdk.js';
export {summarizeTelemetry} from '../../video/host/telemetry-summary.js';
import {pageOf} from './mcp-pagination.js';
import {readStagedProject,selectVideoMode} from './video-modes.js';
import {isVideoFileInput} from './video-input-path.js';
import type {TaskInfo} from '../contracts/index.js';
import type {CountryDirectoryEntry} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/country-directory.js';
import {NomosDirector} from './director.js';
import {ensureHostHandle} from './host-client.js';
import {workflowCommands as command} from '../contracts/workflow-commands.js';
import {workflowHandlers} from './workflow-commands.js';
import {coverPathFor4x3,findExportMedia,previousExportSettings,readExportPage,readRenderSummary} from './export-directory.js';
import type {Tasks} from './tasks.js';
import {EXPORTS,RUNTIME} from './paths.js';
import {ScriptInputError} from './script-input.js';
import {createBattleInteractions,type BattleInteractions} from '../../video/host/interactions.js';
import {LiveSession} from '../../video/host/live-session.js';

export interface RpcRequest {
 jsonrpc?:string;
 id?:string|number|null;
 method:string;
 params?:any;
}

export interface McpSurfaceOptions {
 registry?:typeof toolRegistry;
 tasks?:Tasks;
 hostUrl?:string;
 director?:NomosDirector;
 countryDirectory?:()=>Promise<CountryDirectoryEntry[]>;
}

async function completedExportDetails(task:TaskInfo|undefined){
 if(task?.kind!=='export'||task.state!=='completed'||!task.output)return {};
 const folder=dirname(task.output);
 const result=task.result as {coverPath?:string;coverPath4x3?:string;coverMode?:string;coverTime?:number}|undefined;
 const coverPath=result?.coverPath??findExportMedia(folder).coverPath;
 const coverPath4x3=result?.coverPath4x3??coverPathFor4x3(coverPath);
 const cover=existsSync(coverPath);
 return {cover,coverPath:cover?coverPath:undefined,coverPath4x3:cover&&existsSync(coverPath4x3)?coverPath4x3:undefined,
  coverMode:cover?result?.coverMode:undefined,coverTime:cover?result?.coverTime:undefined,render:await readRenderSummary(folder)};
}

function recentTasks(tasks:TaskInfo[],limit:number){
 return [...tasks].sort((a,b)=>(a.created??'').localeCompare(b.created??'')).slice(-limit);
}

export const NOMOS_MCP_TOOLS=toolRegistry.tools;

export class UnifiedNomosMcp {
 readonly interactions?:BattleInteractions;
 get live(){return this.interactions?.live;}
 private currentDirector?:NomosDirector;
 private get director(){
  return this.currentDirector??=new NomosDirector({externalUrl:this.opts.hostUrl,countryDirectory:this.opts.countryDirectory});
 }
 private registry:typeof toolRegistry;
 private context:ToolContext;
 private builtinContexts:ReadonlyMap<ToolModule,ToolContext>;


 constructor(private opts:McpSurfaceOptions={}){
  this.currentDirector=opts.director;
  this.registry=opts.registry??toolRegistry;
  const url=async()=>this.opts.hostUrl??(await ensureHostHandle()).url;
  const host={map:createHostMap(async(path,init)=>fetch(new URL(path,await url()),init))};
  this.context={host};
  const surface=this;
  const battleContext:BattleToolContext={host,hostUrl:url,get director(){return surface.director;},
   get interactions(){
    if(!surface.interactions)throw Error('对战会话未挂载');
    return surface.interactions;
   }};
  const hostContext={
   host,
   catalog:this.registry.catalog,describe:this.registry.describe,
   runHostTool:(name:string,args:unknown)=>this.runHostTool(name,args),
  };
  this.builtinContexts=new Map<ToolModule,ToolContext>(
   [[hostModule,hostContext],[battleModule,battleContext]],
  );
  if(opts.hostUrl&&opts.tasks){
   const live=new LiveSession(opts.hostUrl,this.director,(name,args)=>this.callTool(name,args),summarizeTelemetry);
   this.interactions=createBattleInteractions(opts.hostUrl,live);
  }
 }

 private get tasks(){
  if(!this.opts.tasks)throw Error('对战任务队列未挂载');
  return this.opts.tasks;
 }

 async invokeTool(tool:string,input:unknown,signal?:AbortSignal){
  const {name,args}=this.registry.resolveCall(tool,input);
  return this.live?.handlesTool(name)?this.live.tool(name,args):this.callTool(name,args,signal);
 }

 async callTool(name:string,args:any={},signal?:AbortSignal){
  const result=await this.registry.invoke(name,args,this.context,this.builtinContexts,signal);
  return result as {content:any[]};
 }

 private async runHostTool(name:string,args:any){
  if(name==='nomos_system_status'){
   const {hostUrl,hasActiveBattle,title,pair,currentTime,savedDraftExists,...details}=this.director.getDirectorSummary();
   const includeDiagnostics=args?.includeDiagnostics===true;
   const preferred=hostUrl||this.opts.hostUrl;
   const taskSummary=this.opts.tasks?.list()??[];
   const settingsPath=join(RUNTIME,'viewer-settings.json');
   let viewSummary:Record<string,unknown>|null=null;
   if(includeDiagnostics&&existsSync(settingsPath)){
    try{
     const vs=JSON.parse(await readFile(settingsPath,'utf8')) as Record<string,unknown>;
     viewSummary={
      sunLon:vs.sunLon,
      globeLighting:vs.globeLighting,
      projection:vs.projection,
      frontFieldStrength:vs.frontFieldStrength,
      frontSurgeKm:vs.frontSurgeKm,
      frontTemperature:vs.frontTemperature
     };
    }catch{}
   }
   return{content:[{type:'text',text:JSON.stringify({
    ready:!!this.opts.tasks,
    hostUrl:preferred,
    ...(includeDiagnostics?{view:viewSummary}:{}),
    director:{hasActiveBattle,title,pair,...(!this.live?{currentTime}:{}),savedDraftExists,...(includeDiagnostics?details:{})},
    recentTasks:recentTasks(taskSummary,3).map(t=>({id:t.id,kind:t.kind,state:t.state,progress:t.progress,...(includeDiagnostics&&t.output?{output:t.output}:{})}))
   })}]};
  }

  if(name===command.exportVideo){
   if(args?.workers!==undefined&&(!Number.isInteger(args.workers)||args.workers<1||args.workers>9))throw Error('workers 须为 1 至 9 的整数，也可省略由宿主自动选择');
   if([args?.project,args?.scriptSource,args?.folder].filter(v=>v!==undefined).length>1)throw Error('project、scriptSource、folder 只能选择一个输入；可用 output 指定续导目录');
   if(args?.reuseExportSettings&&(!args.folder||args.scriptSource))throw Error('reuseExportSettings 需要 folder，且不能同时传 scriptSource');
   const previous=args?.reuseExportSettings?await previousExportSettings(EXPORTS,args.folder):{};
   const stored=args?.folder?await readStagedProject(EXPORTS,args.folder):undefined;
   const input=args?.project!==undefined?{project:args.project}:stored?{project:stored}:
    args?.scriptSource!==undefined?{script:args.scriptSource}:{script:await this.director.resolveCompileScript({folder:args?.folder})};
   if(!isVideoFileInput('project' in input?input.project:input.script))selectVideoMode(input);
   if(!this.live?.state.session)await this.director.releaseBrowser();
   const requestedOutput=args?.output||(args?.resume&&args?.folder?args.folder:undefined);
   const exportCfg={
    ...previous,
    ...input,
    ...(!args?.scriptSource&&args?.folder?{timingReference:args.folder}:{}),
    ...(requestedOutput?{output:requestedOutput}:{}),
    ...(args?.width!==undefined?{width:args.width}:{}),
    ...(args?.height!==undefined?{height:args.height}:{}),
    ...(args?.fps!==undefined?{fps:args.fps}:{}),
    ...(args?.workers!==undefined?{workers:args.workers}:{}),
    ...(args?.start!==undefined?{start:args.start}:{}),
    ...(args?.duration!==undefined?{duration:args.duration}:{}),
    ...(args?.skipIntro!==undefined?{skipIntro:args.skipIntro}:{}),
    ...(args?.resume!==undefined?{resume:args.resume}:{}),
    ...(args?.generateCover!==undefined?{generateCover:args.generateCover}:{}),
    ...(args?.coverMode?{coverMode:args.coverMode}:{})
   };
   const waitMs=Math.max(0,Math.min(45,Number(args?.waitSeconds??0)))*1000;
   const created=workflowHandlers[command.exportVideo](this.tasks,exportCfg);
   const task=await workflowHandlers[command.taskStatus](this.tasks,created.id,waitMs);
   return{content:[{type:'text',text:JSON.stringify({taskId:task?.id,state:task?.state,progress:task?.progress,message:task?.message,output:task?.output,...await completedExportDetails(task)})}]};
  }

  if(name===command.listExports){
   const list=await workflowHandlers[command.listExports](EXPORTS,args?.completedOnly===true,args?.filter);
   const {rows,...page}=pageOf(list,args,12,50);
   return{content:[{type:'text',text:JSON.stringify({...page,exports:await readExportPage(EXPORTS,rows,args?.verbose===true)})}]};
  }

  if(name==='nomos_generate_cover'){
   const res=await this.director.generateCover(args||{});
   const paths=res.coverPath4x3?[res.coverPath,res.coverPath4x3]:[res.coverPath];
   const images=await Promise.all(paths.map(path=>readFile(path)));
   return{
    content:[
     {type:'text',text:JSON.stringify(res)},
     ...images.map(image=>({type:'image' as const,data:image.toString('base64'),mimeType:'image/jpeg'}))
    ]
   };
  }

  if(name===command.taskStatus){
   const waitMs=Math.max(0,Math.min(60,Number(args?.waitSeconds??0)))*1000;
   if(args?.taskId){
    const task=await workflowHandlers[command.taskStatus](this.tasks,String(args.taskId),waitMs);
    if(!task)throw Error('Task not found: '+args.taskId);
    return{content:[{type:'text',text:JSON.stringify(args.verbose?{taskId:task.id,state:task.state,progress:task.progress,created:task.created,message:task.message,output:task.output,...await completedExportDetails(task)}:{state:task.state,progress:task.progress,msg:task.message,output:task.output})}]};
   }
   const list=workflowHandlers[command.taskStatus](this.tasks);
   const limit=Math.max(1,Math.min(50,Math.trunc(Number(args?.limit??5))||5));
   const trimmed=Array.isArray(list)?recentTasks(list,limit).map(t=>({id:t.id,kind:t.kind,state:t.state,progress:t.progress,created:t.created})):list;
   return{content:[{type:'text',text:JSON.stringify(trimmed)}]};
  }

  if(name===command.cancelTask){
   return{content:[{type:'text',text:JSON.stringify(workflowHandlers[command.cancelTask](this.tasks,String(args.taskId)))}]};
  }

  throw Error('Unknown tool: '+name);
 }

 async handleRpc(req:RpcRequest,signal?:AbortSignal):Promise<unknown|null>{
  const id=req.id;
  const isNotification=id===undefined||id===null||req.method?.startsWith('notifications/');
  if(req.method==='initialize'){
   const clientProto=typeof req.params?.protocolVersion==='string'?req.params.protocolVersion:'2024-11-05';
   return{jsonrpc:'2.0',id,result:{protocolVersion:clientProto,capabilities:{tools:{}},serverInfo:{name:'nomos-unified-mcp',version:'1.0.0'}}};
  }
  if(req.method==='notifications/initialized'||isNotification)return null;
  if(req.method==='ping')return{jsonrpc:'2.0',id,result:{}};
  if(req.method==='tools/list')return{jsonrpc:'2.0',id,result:{tools:this.registry.tools}};
  if(req.method==='tools/call'){
   try{
    const result=await this.invokeTool(req.params?.name,req.params?.arguments,signal);
    return{jsonrpc:'2.0',id,result};
   }catch(err){
    if(err instanceof ScriptInputError)return{jsonrpc:'2.0',id,error:err.rpcError};
    const reason=String((err as Error).message||err).split(/\r?\n\s+at /)[0].replace(/^(?:page\.evaluate: )?(?:Error: )?/,'');
    const code=reason.includes('最近候选')?'invalid_field_points':/版本已变化|草案已更新/.test(reason)?'stale_revision':
     /超时|timeout/i.test(reason)?'timeout':/未被认领|已撤回/.test(reason)?'not_claimed':'operation_failed';
    const data:{code:string;reason:string;suggestions?:unknown}={code,reason};
    if(code==='invalid_field_points'){
     try{data.suggestions=JSON.parse(reason.slice(reason.indexOf('[')));}catch{/* preserve the original message */}
    }
    return{jsonrpc:'2.0',id,result:{content:[{type:'text',text:reason}],structuredContent:data,isError:true}};
   }
  }
  return{jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found: '+req.method}};
 }

 async close(){
  this.interactions?.close();
  await this.currentDirector?.close().catch(()=>{});

 }
}
