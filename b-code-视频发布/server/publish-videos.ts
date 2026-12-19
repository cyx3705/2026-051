import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {basename,dirname,extname,join,resolve} from 'node:path';
import type {ToolModes} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {videoKindLabels} from '../../b-code-共享组件/media/contracts/video-form.js';
import {inspectVideoFolder} from '../../b-code-共享组件/media/host/video-folder.js';
import type {BilibiliPublishConfig,ExportFolderSummary} from '../contracts/publishing.js';

type Source=NonNullable<ToolModes[number]['videoSources']>[number];
export type Video=ExportFolderSummary&{receipt:string};
async function optionalJson(file:string){
 try{return JSON.parse(await readFile(file,'utf8'));}catch{return undefined;}
}
async function firstMp4InFolder(dir:string):Promise<string|undefined>{
 const named=join(dir,basename(dir)+'.mp4');
 if(existsSync(named))return named;
 const entries=await readdir(dir,{withFileTypes:true}).catch(()=>[]);
 const mp4=entries.filter(e=>e.isFile()&&/\.mp4$/i.test(e.name)).map(e=>e.name).sort((a,b)=>a.localeCompare(b))[0];
 return mp4?join(dir,mp4):undefined;
}
async function describe(runtime:string,path:string,label:string,source?:Source):Promise<Video|undefined>{
 const stat=await lstat(path).catch(()=>null);
 if(!stat?.isFile()||!stat.size||extname(path).toLowerCase()!=='.mp4')return;
 const dir=dirname(path),stem=basename(path,extname(path)),folderLayout=source?.layout==='folders';
 const folder=folderLayout?basename(dir):basename(path);
 const receipt=folderLayout?join(dir,'bilibili-publish.json'):join(runtime,'bilibili','receipts',createHash('sha256').update(path).digest('hex')+'.json');
 const published=await optionalJson(receipt);
 if(folderLayout){
  const check=await inspectVideoFolder(dir);
  if(check.compliant&&check.form){
   const form=check.form;
   return {
    source:videoKindLabels[form.kind],
    folder,
    title:form.title,
    hasMp4:true,
    mp4Path:check.paths.video,
    mp4SizeBytes:stat.size,
    updatedAt:stat.mtime.toISOString(),
    hasCover:true,
    coverPath:check.paths.cover,
    receipt,
    published,
    fixedDeclaration:form.declaration,
    fixedPartition:form.partition,
    fixedTags:form.tags,
    defaultDescription:form.description,
    compliant:true,
    issues:[],
    kind:form.kind,
   };
  }
  return {
   source:label,
   folder,
   title:folder,
   hasMp4:true,
   mp4Path:path,
   mp4SizeBytes:stat.size,
   updatedAt:stat.mtime.toISOString(),
   hasCover:false,
   coverPath:undefined,
   receipt,
   published,
   fixedDeclaration:source?.declaration??'',
   fixedPartition:source?.partition||'知识',
   fixedTags:source?.tags??['Nomos','地图','地理'],
   defaultDescription:folder,
   compliant:false,
   issues:check.issues,
  };
 }
 return {
  source:label,
  folder,
  title:stem,
  hasMp4:true,
  mp4Path:path,
  mp4SizeBytes:stat.size,
  updatedAt:stat.mtime.toISOString(),
  hasCover:false,
  coverPath:undefined,
  receipt,
  published,
  fixedDeclaration:source?.declaration??'',
  fixedPartition:source?.partition||'知识',
  fixedTags:source?.tags??['Nomos','地图','地理'],
  defaultDescription:stem,
  compliant:false,
  issues:['不在 z-视频 对齐目录中'],
 };
}
export async function listVideos(runtime:string,modes:ToolModes){
 const results=new Map<string,Video>();
 async function scan(source:Source,label:string){
  const entries=await readdir(source.dir,{withFileTypes:true}).catch(error=>{
   if(error.code==='ENOENT')return [];
   throw error;
  });
  const add=async(path:string)=>{
   const item=await describe(runtime,path,label,source);
   if(item)results.set(path,item);
  };
  for(const entry of entries){
   if(entry.name.startsWith('.'))continue;
   const path=join(source.dir,entry.name);
   if(source.layout==='folders'&&entry.isDirectory()){
    const mp4=await firstMp4InFolder(path);
    if(mp4)await add(mp4);
   }else if(source.layout==='projects'&&entry.isDirectory()){
    await scan({...source,layout:'files',dir:path},label);
   }else if(source.layout!=='folders'&&entry.isFile()&&/\.mp4$/i.test(entry.name))await add(path);
  }
 }
 if(process.env.NOMOS_VIDEO_DIR)await scan({dir:resolve(process.env.NOMOS_VIDEO_DIR),layout:'projects'},'宿主');
 for(const mode of modes)for(const source of mode.videoSources??[])await scan(source,mode.label);
 return [...results.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
export async function selectVideo(runtime:string,modes:ToolModes,config:BilibiliPublishConfig){
 if(!config||typeof config!=='object')throw Error('无效的投稿配置');
 for(const key of ['account','title','folder','videoPath','description','coverPath','declaration','partition','appendToBvid','partTitle'] as const){
  if(config[key]!==undefined&&typeof config[key]!=='string')throw Error(key+' 须为字符串');
 }
 if(config.title!==undefined&&!config.title.trim())throw Error('投稿标题不能为空');
 if(config.tags!==undefined&&(!Array.isArray(config.tags)||config.tags.some(t=>typeof t!=='string')))throw Error('请提供文字标签');
 if(config.appendLatest!==undefined&&typeof config.appendLatest!=='boolean')throw Error('appendLatest 须为布尔值');
 if(config.isDraft!==undefined&&typeof config.isDraft!=='boolean')throw Error('isDraft 须为布尔值');
 if((config.appendLatest||config.appendToBvid)&&config.isDraft!==false)throw Error('追加分P需要明确 isDraft=false');
 if(config.appendToBvid&&!/^BV[0-9A-Za-z]{10}$/.test(config.appendToBvid))throw Error('无效 BV 号');
 if(config.coverPath&&(!/\.(jpg|jpeg|png|webp)$/i.test(config.coverPath)||!(await lstat(config.coverPath)).isFile()))throw Error('请指定有效的封面图片');
 const videos=await listVideos(runtime,modes);
 let selected:Video|undefined;
 if(config.videoPath){
  const path=resolve(config.videoPath);
  const item=videos.find(x=>x.mp4Path===path)??await describe(runtime,path,'本机');
  if(item&&(!config.folder||config.folder===item.folder||config.folder===basename(dirname(path))))selected=item;
 }else if(config.folder){
  const items=videos.filter(x=>x.folder===config.folder);
  if(items.length>1)throw Error('有同名成片，请使用 videoPath 选择');
  selected=items[0];
 }
 if(!selected)throw Error('请指定已有 MP4 文件 videoPath 或导出目录名 folder');
 if(!selected.compliant)throw Error('视频不合规：'+selected.issues.join('；'));
 if(config.title!==undefined&&config.title!==selected.title)throw Error('标题须与表单一致');
 if(config.coverPath!==undefined&&selected.coverPath&&resolve(config.coverPath)!==resolve(selected.coverPath)){
  throw Error('封面须使用 '+basename(selected.coverPath));
 }
 return selected;
}
