import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {
 VIDEO_FORM_FILE,
 validateVideoForm,
 videoMediaNames,
 type VideoForm,
} from '../contracts/video-form.js';

export interface VideoFolderPaths {
 name:string;
 dir:string;
 video:string;
 cover:string;
 cover4x3:string;
 form:string;
}

export function videoFolderPaths(dir:string):VideoFolderPaths{
 const abs=resolve(dir);
 const name=basename(abs);
 const media=videoMediaNames(name);
 return {
  name,
  dir:abs,
  video:join(abs,media.video),
  cover:join(abs,media.cover),
  cover4x3:join(abs,media.cover4x3),
  form:join(abs,VIDEO_FORM_FILE),
 };
}

export async function writeVideoForm(dir:string,form:VideoForm,expectedName=basename(resolve(dir))):Promise<string>{
 const issues=validateVideoForm(form,expectedName);
 if(issues.length)throw Error('视频表单校验失败：'+issues.join('；'));
 const target=join(resolve(dir),VIDEO_FORM_FILE);
 await writeFile(target,JSON.stringify(form,null,2),'utf8');
 return target;
}

async function statOrUndefined(file:string){
 return stat(file).catch((error:NodeJS.ErrnoException)=>{
  if(error.code==='ENOENT'||error.code==='ENOTDIR')return undefined;
  throw error;
 });
}

export async function clearVideoFolder(target:string):Promise<void>{
 const abs=resolve(target);
 const info=await statOrUndefined(abs);
 if(!info)return;
 const trash=join(dirname(abs),'.replaced-'+randomUUID());
 await rename(abs,trash);
 await rm(trash,{recursive:true,force:true});
}

export async function replaceVideoFolder(stage:string,target:string):Promise<void>{
 const absStage=resolve(stage),absTarget=resolve(target);
 await mkdir(dirname(absTarget),{recursive:true});
 const existing=await statOrUndefined(absTarget);
 if(!existing){
  await rename(absStage,absTarget);
  return;
 }
 const trash=join(dirname(absTarget),'.replaced-'+randomUUID());
 await rename(absTarget,trash);
 try{
  await rename(absStage,absTarget);
 }catch(error){
  await rename(trash,absTarget).catch(()=>{});
  throw error;
 }
 await rm(trash,{recursive:true,force:true});
}

export interface VideoFolderInspection {
 compliant:boolean;
 issues:string[];
 form?:VideoForm;
 paths:VideoFolderPaths;
}

export async function inspectVideoFolder(dir:string):Promise<VideoFolderInspection>{
 const paths=videoFolderPaths(dir);
 const issues:string[]=[];
 let form:VideoForm|undefined;
 const formText=await readFile(paths.form,'utf8').catch((error:NodeJS.ErrnoException)=>{
  if(error.code==='ENOENT'||error.code==='ENOTDIR')return undefined;
  throw error;
 });
 if(formText===undefined){
  issues.push(`缺少 ${VIDEO_FORM_FILE}`);
 }else{
  try{
   const parsed=JSON.parse(formText.replace(/^\uFEFF/,''));
   const formIssues=validateVideoForm(parsed,paths.name);
   if(formIssues.length)issues.push(...formIssues);
   else form=parsed as VideoForm;
  }catch{
   issues.push(`${VIDEO_FORM_FILE} 不是有效 JSON`);
  }
 }
 const media=videoMediaNames(paths.name);
 const [videoStat,coverStat,cover4x3Stat]=await Promise.all([
  statOrUndefined(paths.video),
  statOrUndefined(paths.cover),
  statOrUndefined(paths.cover4x3),
 ]);
 if(!videoStat?.isFile()||!videoStat.size)issues.push(`缺少视频文件 ${media.video}`);
 if(!coverStat?.isFile()||!coverStat.size)issues.push(`缺少封面文件 ${media.cover}`);
 if(!cover4x3Stat?.isFile()||!cover4x3Stat.size)issues.push(`缺少 4:3 封面文件 ${media.cover4x3}`);
 return {compliant:issues.length===0,issues,form,paths};
}
