import {randomUUID} from 'node:crypto';
import {mkdir,readFile,readdir,rename,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import type {HostTool,ToolModes} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import type {BilibiliPublishConfig,TaskInfo} from '../contracts/publishing.js';
import {createBilibili} from './bilibili.js';
import {command,publishSchemas} from './publish-schemas.js';
import {listVideos,selectVideo} from './publish-videos.js';

const prefix='/host/publish/';
const text=(value:unknown)=>({type:'text',text:JSON.stringify(value)});
const json=(value:unknown,status=200)=>({status,json:value});
const taskResult=(t:TaskInfo)=>({...t,taskId:t.id,msg:t.message});

export function createPublishingTools(runtime:string,service=createBilibili(runtime)):HostTool[]{
 const dir=join(runtime,'bilibili','tasks');
 const tasks=new Map<string,TaskInfo>();
 let running:{task:TaskInfo;controller:AbortController}|undefined;
 async function save(task:TaskInfo){
  const path=join(dir,task.id+'.json');
  await mkdir(dir,{recursive:true});
  await writeFile(path+'.tmp',JSON.stringify(task,null,2));
  await rename(path+'.tmp',path);
 }
 async function restore(){
  const files=await readdir(dir).catch(error=>{
   if(error.code==='ENOENT')return [];
   throw error;
  });
  for(const file of files){
   if(!/^[a-f0-9-]+\.json$/i.test(file))continue;
   const t:TaskInfo=await readFile(join(dir,file),'utf8').then(JSON.parse).catch(()=>null);
   if(!t||t.kind!=='bilibili'||file!==t.id+'.json')continue;
   if(t.state==='running'||t.state==='queued'){
    t.state='failed';t.message='宿主中断，请先核对创作中心的稿件状态';
    await save(t);
   }
   tasks.set(t.id,t);
  }
 }
 let ready:Promise<void>|undefined;
 const init=()=>ready??=restore();
 const list=()=>[...tasks.values()].sort((a,b)=>a.created.localeCompare(b.created));
 function get(id:string){
  const task=tasks.get(id);
  if(!task)throw Error('投稿任务不存在');
  return task;
 }
 async function wait(id:string,seconds:unknown){
  const task=get(id),end=Date.now()+Math.min(60,Number(seconds)||0)*1000;
  while(task.state==='running'&&Date.now()<end)await delay(200);
  return task;
 }
 function cancel(id:string){
  const task=get(id);
  if(task===running?.task)running.controller.abort();
  return task;
 }
 async function start(modes:ToolModes,config:BilibiliPublishConfig){
  const video=await selectVideo(runtime,modes,config);
  if(running)throw Error('已有投稿任务正在执行');
  const task:TaskInfo={id:randomUUID(),kind:'bilibili',state:'running',progress:0,message:'正在准备投稿',created:new Date().toISOString()};
  const controller=new AbortController();
  running={task,controller};
  tasks.set(task.id,task);
  async function run(){
   let outcome:Partial<TaskInfo>;
   try{
    await save(task);
    const result=await service.publishBilibiliVideo(video,config,controller.signal,(n,msg)=>{task.progress=n;task.message=msg;});
    outcome={result,output:result.receiptPath||result.url,state:'completed',progress:1,
     message:result.mode==='draft'?'B 站草稿保存完成':'B 站投稿提交完成'};
   }catch(error){
    outcome={state:controller.signal.aborted?'cancelled':'failed',
     message:controller.signal.aborted?'投稿任务已取消':(error as Error).message};
   }
   // A terminal status must not race the final write or the module's busy flag.
   try{await save({...task,...outcome});}
   finally{Object.assign(task,outcome);running=undefined;}
  }
  void run().catch(error=>console.error('投稿任务写盘失败',error));
  return task;
 }
 function checkIdle(){
  if(running)throw Error('投稿期间无法更改登录会话');
 }
 async function logout(account?:string){
  checkIdle();
  return service.logoutBilibili(account);
 }
 function login(refresh=false,headless=true,timeout=300000){
  checkIdle();
  void service.startBilibiliLogin(timeout,headless,refresh).catch(()=>{});
 }
 const http:HostTool['http']={prefix,async handle(method,url,body,modes){
  await init();
  const path=url.pathname.slice(prefix.length),q=url.searchParams,account=q.get('account')||undefined;
  if(method==='GET'){
   if(path==='bilibili/status')return json(await service.getBilibiliStatus(!running&&q.get('verify')==='1',account));
   if(path==='bilibili/qr.png'){
    const file=await service.getBilibiliQrPath();
    return file?{status:200,file}:json({error:'没有进行中的扫码登录'},404);
   }
   if(path==='exports-list')return json(await listVideos(runtime,modes));
   if(path==='tasks')return json(list());
   if(path.startsWith('tasks/'))return json(get(path.slice(6)));
  }
  if(method==='POST'){
   if(path==='bilibili/login'){
    login(q.get('refresh')==='1',q.get('headed')!=='1',Number(q.get('timeout'))||300000);
    return json(await service.getBilibiliStatus(),202);
   }
   if(path==='bilibili/logout')return json(await logout(account));
   if(path==='tasks/bilibili')return json(await start(modes,body as BilibiliPublishConfig),202);
   const match=/^tasks\/([^/]+)\/cancel$/.exec(path);
   if(match)return json(cancel(match[1]));
  }
  return json({error:'未知发布接口'},404);
 }};
 return publishSchemas.map(definition=>{
  const {name}=definition;
  const legacy=name===command.status?'nomos_task_status':name===command.cancel?'nomos_cancel_task':undefined;
  return {definition,...name===command.publish?{http,busy:()=>!!running||!!service.loginActive?.(),close(){running?.controller.abort();service.close();}}:{},
   accepts:(tool,args)=>tool===legacy&&tasks.has(String(args.taskId)),
   async call(args,modes){
    await init();
    const account=typeof args.account==='string'?args.account:undefined;
    switch(name){
     case command.accountStatus:return {content:[text(await service.getBilibiliStatus(!running&&args.verify!==false,account))]};
     case command.logout:return {content:[text(await logout(account))]};
     case command.login:{
      login(args.refresh===true);
      for(let i=0;i<15;i++){
       await delay(350);
       const status=await service.getBilibiliStatus();
       if(!status.loginInProgress||status.qrAvailable){
        const file=await service.getBilibiliQrPath();
        return {content:[text({status}),...file?[{type:'image',mimeType:'image/png',data:(await readFile(file)).toString('base64')}]:[]]};
       }
      }
      return {content:[text({status:await service.getBilibiliStatus()})]};
     }
     case command.videos:{
      const videos=await listVideos(runtime,modes);
      const matches=videos.filter(v=>v.title.includes(String(args.filter??'')));
      return {content:[text(args.verbose===true?matches:matches.map(({title,source,mp4Path,coverPath,folder,published})=>({title,source,mp4Path,coverPath,folder,bvid:published?.bvid})))]};
     }
     case command.publish:{
      const task=await start(modes,args);
      return {content:[text(taskResult(await wait(task.id,args.waitSeconds??5)))]};
     }
     case command.status:return {content:[text(args.taskId?taskResult(await wait(String(args.taskId),args.waitSeconds)):list().map(taskResult))]};
     case command.cancel:return {content:[text(taskResult(cancel(String(args.taskId))))]};
    }
   }};
 });
}
