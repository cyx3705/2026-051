import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {HistoryTask} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import {openHistoryProject} from './history-projects.js';
import {takeHistoryPhotos,type PhotoRequest} from './history-photo.js';
import {exportHistory} from './export-history.js';

/** One Studio queue. Terminal receipts survive module replacement between UI polls. */
export function historyExports(runtime:string,lifetime:AbortSignal,occupied:()=>boolean,render=exportHistory){
 type Job={task:HistoryTask;controller:AbortController;done:Promise<void>};
 const dir=join(runtime,'history-exports');
 let current:Job|undefined,shooting=false;
 async function photo(id:string,photos:PhotoRequest[]){
  if(shooting||current||occupied())throw Error('已有视频或图片正在导出');
  shooting=true;
  try{return await takeHistoryPhotos(id,photos,AbortSignal.any([lifetime,AbortSignal.timeout(600000)]));}
  finally{shooting=false;}
 }
 const recent=new Map<string,HistoryTask>();
 const file=(id:string)=>join(dir,id+'.json');
 async function status({taskId}:{taskId:string}){
  if(typeof taskId!=='string'||!/^[a-f0-9-]{36}$/.test(taskId))throw Error('无效的历史导出任务编号');
  const task=recent.get(taskId);
  if(task)return {...task};
  try{return JSON.parse(await readFile(file(taskId),'utf8')) as HistoryTask;}
  catch{throw Error('未找到历史导出任务');}
 }
 async function cancel(args:{taskId:string}){
  if(current&&current.task.taskId===args.taskId)current.controller.abort();
  return status(args);
 }
 function start(args:any,onProgress?:(n:number)=>void){
  if(shooting||current||occupied())throw Error('已有视频或图片正在导出');
  if((args.id===undefined)===(args.project===undefined))throw Error('请提供专题 id 或 project，二选一');
  if(args.view!==undefined&&(!args.view||typeof args.view!=='object'||Array.isArray(args.view)))throw Error('无效的画面设置');
  if(args.slice!==undefined&&(!args.slice||typeof args.slice.eventId!=='string'||!Number.isFinite(args.slice.seconds)||args.slice.seconds<=0))throw Error('切片需要 eventId 和正数 seconds');
  const task:HistoryTask={taskId:randomUUID(),state:'running',progress:0};
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,lifetime]);
  const job:Job={task,controller,done:Promise.resolve()};
  current=job;
  recent.set(task.taskId,task);
  if(recent.size>32)recent.delete(recent.keys().next().value);
  job.done=(async()=>{
   try{
    const opened=args.id===undefined?undefined:await openHistoryProject(args.id);
    const project=opened?opened.project:args.project;
    const folder=opened&&!args.slice?dirname(opened.projectPath):undefined;
    signal.throwIfAborted();
    const output=await render({project,view:args.view??{},slice:args.slice,musicClipId:args.musicClipId,...(folder?{folder}:{})},signal,n=>{
     task.progress=n;
     onProgress?.(n);
    });
    signal.throwIfAborted();
    Object.assign(task,{output,state:'completed',progress:1});
   }catch(error){
    task.state=signal.aborted?'cancelled':'failed';
    task.error=signal.aborted?'历史导出已取消':(error as Error).message;
   }finally{
    try{
     await mkdir(dir,{recursive:true});
     await writeFile(file(task.taskId),JSON.stringify(task));
    }catch(error){console.error('历史导出回执保存失败',error);}
    finally{current=undefined;}
   }
  })();
  return job;
 }
 return {busy:()=>shooting||!!current,photo,start,status,cancel,close:()=>current?.controller.abort()};
}
