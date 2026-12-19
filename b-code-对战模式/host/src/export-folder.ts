import {mkdir,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {normalizeVideoTitle,withKindPrefix} from '../../../b-code-共享组件/media/contracts/video-form.js';
import {clearVideoFolder} from '../../../b-code-共享组件/media/host/video-folder.js';
import {EXPORTS} from './paths.js';

export {normalizeVideoTitle};

let allocationChain:Promise<void>=Promise.resolve();

export async function allocateExportFolder(requestedOutput?:string,resume=false,fallbackName='battle',root=EXPORTS):Promise<{folderName:string;folder:string}>{
 if(requestedOutput!==undefined&&typeof requestedOutput!=='string')throw Error('视频标题须为文字');
 await mkdir(root,{recursive:true});
 if(resume){
  const folderName=requestedOutput??withKindPrefix('battle',fallbackName);
  if(!folderName||folderName.startsWith('.')||/[\\/:*?"<>|\x00-\x1f]/.test(folderName)||/[. ]$/.test(folderName))throw Error('续导需要完整导出目录名');
  const folder=resolve(root,folderName);
  if(!(await stat(folder).catch(error=>{if(error.code!=='ENOENT')throw error;}))?.isDirectory())throw Error('找不到续导目录：'+folderName);
  return{folderName,folder};
 }
 const folderName=withKindPrefix('battle',requestedOutput??'',normalizeVideoTitle(fallbackName));
 const folder=resolve(root,folderName);
 const run=allocationChain.then(async()=>{
  await clearVideoFolder(folder);
  await mkdir(folder,{recursive:true});
  return{folderName,folder};
 });
 allocationChain=run.then(()=>undefined,()=>undefined);
 return run;
}
