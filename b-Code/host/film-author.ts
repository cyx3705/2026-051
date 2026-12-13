import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {parseCountryPhotoRequest,isCustomPhotoCountry} from '../contracts/country-photo.js';
import {filmTool,rounds,roundKey,roundLabel,writingContext,writingHelp,authorNote,nextRound,minChars,lineLimit,fillRound,makeProfile,type FilmScript,type Round} from '../contracts/film-script.js';
import {economyShares,type EconomyShare} from './film-economy.js';
import {videoPath,filmTimeline,checkMarkerView,markerSeconds,type FilmMarkers,type FilmCity,type PhotoFilmScene} from '../contracts/photo-video.js';
import {EXPORTS,NOMOS_RENDER_URL} from '../src/paths.js';
import {resolvePhotoSubject} from './country-photo.js';
import {renderReferences,exportFilm} from './export-photo-video.js';

const root=join(EXPORTS,'film-drafts');
const require=createRequire(import.meta.url);
const identifier=(id:unknown)=>{
 if(typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))throw Error('编号无效');
 return id;
};
const json=(data:unknown)=>({type:'text',text:JSON.stringify(data)});
type Draft={name:string;country:string;edited:boolean;script:FilmScript;
 setting?:string;notes?:Partial<Record<Round,string>>;cityLabels?:FilmCity[];
 economyShares?:EconomyShare[];economyWarning?:string;
 music?:{track:string;start:number;clipId:string};output?:string};
type Job={state:'preparing'|'exporting';progress:number;abort:AbortController};
const jobs=new Map<string,Job>();
const busy=new Set<string>();
export const filmBusy=()=>jobs.size>0;
const folder=(id:string)=>join(root,identifier(id));
async function save(file:string,data:unknown){
 const tmp=file+'.'+randomUUID()+'.tmp';
 await writeFile(tmp,JSON.stringify(data));
 await rename(tmp,file);
}
async function load(file:string){
 try{return JSON.parse(await readFile(file,'utf8'));}
 catch{throw Error('找不到选区或草稿，请核对编号或重新开始');}
}
async function flagImage(flag:FilmScript['flag']){
 if(typeof flag!=='string')return;
 if(!/^[a-z]{2}$/.test(flag))throw Error('国旗编号无效');
 try{
  const file=require.resolve('flag-icons/flags/4x3/'+flag+'.svg');
  return 'data:image/svg+xml;base64,'+(await readFile(file)).toString('base64');
 }catch{throw Error('没有该国旗，请核对 ISO 两字母代码或填写色条');}
}
export async function saveFilmSelection(input:unknown){
 const selection=parseCountryPhotoRequest(input);
 if(selection.date)throw Error('请切回 2000 年基准地图');
 const id=randomUUID();
 await mkdir(root,{recursive:true});
 await save(join(root,id+'.selection.json'),input);
 return {selection:id};
}
function startJob(id:string,state:Job['state'],work:(job:Job)=>Promise<void>){
 const abort=new AbortController();
 const job={state,progress:0,abort};
 jobs.set(id,job);
 void work(job).catch(async err=>{
  await save(join(folder(id),'error.json'),{message:abort.signal.aborted?'任务已取消':String(err.message??err)}).catch(console.error);
 }).finally(()=>jobs.delete(id));
 return {content:[json({session:id,state,next:'请稍后使用 status 查询',pollSeconds:5})]};
}
async function invoke(a:Record<string,unknown>,occupied:boolean){
 const {action}=a;
 if(action==='start'){
  if(occupied||filmBusy())throw Error('已有出图或导出任务');
  if(Boolean(a.selection)===Boolean(a.country))throw Error('请传入 country 或 selection 其中一项');
  const input=a.selection?await load(join(root,identifier(a.selection)+'.selection.json')):
   {country:a.country,size:'standard',displayQuality:a.displayQuality};
  const selection=parseCountryPhotoRequest(input);
  if(selection.date)throw Error('暂不支持历史日期');
  const setting=authorNote(a.setting);
  const id=randomUUID(),dir=folder(id);
  await mkdir(dir,{recursive:true});
  if(occupied||filmBusy())throw Error('已有任务，请稍后重试');
  return startJob(id,'preparing',async job=>{
   const signal=AbortSignal.any([job.abort.signal,AbortSignal.timeout(300000)]);
   const {id:subjectId,rings,photoEdits,name,baseRings}=await resolvePhotoSubject({...selection,origin:NOMOS_RENDER_URL,signal});
   const scene:PhotoFilmScene={subjectId,rings,baseRings,photoEdits,displayQuality:Number(selection.displayQuality??1)};
   await save(join(dir,'scene.json'),scene);
   const draft:Draft={country:selection.country,name,edited:!!photoEdits.length,setting,script:{lines:{}}};
   draft.cityLabels=await renderReferences(scene,dir,signal);
   if(draft.edited){
    try{
     draft.economyShares=await economyShares(subjectId,photoEdits,signal);
     draft.economyWarning='经济场是无量纲的相对强度。按原生网格中心归属和球面格面积加权，比例仅供估算。极小岛屿和边缘可能漏采，null 或空结果不表示零。统计地域不符、缺失或覆盖不足时不可报全国合计。';
    }catch(error){
     signal.throwIfAborted();
     console.warn('经济场积分失败',error);
     draft.economyWarning='经济场积分不可用，不得从截图推算金额。';
    }
   }
   await save(join(dir,'draft.json'),draft);
  });
 }
 const id=identifier(a.session),dir=folder(id),job=jobs.get(id);
 if(action==='cancel'){
  if(!job)throw Error('没有正在执行的任务');
  job.abort.abort();
  return {content:[json({session:id,state:'cancelling'})]};
 }
 if(job){
  if(action!=='status')throw Error('请等待当前任务结束');
  return {content:[json({session:id,state:job.state,progress:job.progress,pollSeconds:5})]};
 }
 if(busy.has(id))throw Error('正在更新草稿，请稍后重试');
 busy.add(id);
 try{
  const file=join(dir,'draft.json'),errFile=join(dir,'error.json');
  const failure=await readFile(errFile,'utf8').then(s=>JSON.parse(s).message).catch(()=>undefined);
  if(failure&&action==='status')throw Error(failure+'。导出失败可用 read 检查草稿并重试。');
  const draft:Draft=await load(file);
  const musicFile=(token:string)=>join(dir,identifier(token)+'.audio');
  if(action==='fill'){
   draft.script=fillRound(draft.script,a);
   const key=roundKey(a.stage);
   if(key!=='complete'){
    const scene:PhotoFilmScene=await load(join(dir,'scene.json'));
    checkMarkerView(scene.rings,draft.script.markers![key]!);
   }
   const note=authorNote(a.notes);
   if(note)(draft.notes??={})[key]=note;
   else if(a.lines!==undefined&&draft.notes)delete draft.notes[key];
   if(a.stage==='complete')await flagImage(draft.script.flag);
   delete draft.output;
  }else if(action==='select_music'){
   if(nextRound(draft.script))throw Error('请先完成七轮文案和六层标注');
   const clipId=identifier(a.clipId);
   const r=await fetch(NOMOS_RENDER_URL+'/host/music/'+clipId,{redirect:'error',signal:AbortSignal.timeout(30000)});
   if(!r.ok||!r.headers.has('x-nomos-track'))throw Error('请先通过 nomos_music 试听，取得有效 clipId');
   const start=Number(r.headers.get('x-nomos-start'));
   const track=decodeURIComponent(r.headers.get('x-nomos-track')!);
   if(!Number.isFinite(start)||start<0)throw Error('音乐起点无效');
   const data=Buffer.from(await r.arrayBuffer());
   if(!data.length)throw Error('音频为空');
   await writeFile(musicFile(clipId),data);
   draft.music={track,start,clipId};delete draft.output;
  }else if(action==='export'){
   if(!draft.music||nextRound(draft.script))throw Error('需要完成全部介绍、六层标注并试听选曲后才能导出');
   const scene:PhotoFilmScene=await load(join(dir,'scene.json'));
   scene.profile=makeProfile(draft.name,draft.script,await flagImage(draft.script.flag));
   const music={file:musicFile(draft.music.clipId),start:draft.music.start};
   const code=isCustomPhotoCountry(draft.country)?'CUS':draft.country;
   await rm(errFile,{force:true});
   if(occupied||filmBusy())throw Error('已有出图或导出任务');
   return startJob(id,'exporting',async task=>{
    draft.output=await exportFilm(scene,code,task.abort.signal,p=>task.progress=p,music);
    await save(file,draft);
   });
  }else if(action!=='read'&&action!=='status')throw Error('未知操作');
  if(action==='fill'||action==='select_music'){
   await save(file,draft);await rm(errFile,{force:true});
  }
  const pending=nextRound(draft.script);
  const key=action==='read'&&a.stage!==undefined?roundKey(a.stage):pending;
  const state=pending?'writing':draft.output?'done':draft.music?'ready':'music';
  const content:unknown[]=[json({session:id,state,...draft,round:key?rounds.indexOf(key)+1:undefined,stage:key,
   title:key?roundLabel(key):undefined,help:key?writingHelp(key,draft.edited):undefined,minChars:key?minChars(key):undefined,maxLines:key?lineLimit(key):undefined,
   minMarkers:key&&key!=='complete'?2:undefined,markerSeconds,
   durationSec:pending?undefined:filmTimeline(draft.script.markers as FilmMarkers).duration,
   context:writingContext(draft.edited),
   next:pending?'根据 context 和 help 看图写稿，fill 传 session、stage、lines，六个讲解图层另传 markers，notes 留依据和设定。':state==='music'?'用 nomos_music 查曲，试听最多 60 秒，按 durationSec 考虑曲长，再用 select_music 传 clipId':state==='ready'?'调用 export':undefined,
   download:draft.output?'/modes/country-photo/api'+videoPath+'/'+draft.output:undefined,
   file:draft.output?join(EXPORTS,draft.output):undefined})];
  if(key)content.push({type:'image',mimeType:'image/jpeg',data:(await readFile(join(dir,key+'.jpg'))).toString('base64')});
  return {content};
 }finally{busy.delete(id);}
}
export async function filmRpc(req:any,occupied:boolean){
 const {id,method,params}=req??{};
 if(id==null)return null;
 const ok=(result:unknown)=>({jsonrpc:'2.0',id,result});
 if(method==='tools/list')return ok({tools:[filmTool]});
 if(method!=='tools/call'||params?.name!==filmTool.name)return {jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown tool'}};
 try{return ok(await invoke(params.arguments??{},occupied));}
 catch(err){return ok({isError:true,content:[{type:'text',text:(err as Error).message}]});}
}
