import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {basename,dirname,extname,join,resolve} from 'node:path';
import type {ToolModes} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import type {BilibiliPublishConfig,ExportFolderSummary} from '../contracts/publishing.js';

type Source=NonNullable<ToolModes[number]['videoSources']>[number];
export type Video=ExportFolderSummary&{receipt:string};
async function optionalJson(file:string){
 try{return JSON.parse(await readFile(file,'utf8'));}catch{return undefined;}
}
async function describe(runtime:string,path:string,label:string,source?:Source,projectFolder=false):Promise<Video|undefined>{
 const stat=await lstat(path).catch(()=>null);
 if(!stat?.isFile()||!stat.size||extname(path).toLowerCase()!=='.mp4')return;
 const dir=dirname(path),stem=basename(path,extname(path)),folderLayout=source?.layout==='folders';
 const perFolder=folderLayout||projectFolder||(!source&&basename(dir).toLowerCase()!=='exports');
 const folder=folderLayout?basename(dir):basename(path);
 const receipt=folderLayout?join(dir,'bilibili-publish.json'):join(runtime,'bilibili','receipts',createHash('sha256').update(path).digest('hex')+'.json');
 const [info,report,published]=await Promise.all([
  optionalJson(join(dir,stem+'.video-info.json')).then(x=>x??(perFolder?optionalJson(join(dir,'video-info.json')):undefined)),
  perFolder?optionalJson(join(dir,'render-report.json')):undefined,
  optionalJson(receipt)
 ]);
 const title=(typeof info?.title==='string'&&info.title.trim())||(typeof report?.title==='string'&&report.title.trim())||(folderLayout?folder:stem);
 const explicitCover=typeof info?.coverPath==='string'&&info.coverPath.trim()?resolve(dir,info.coverPath.trim()):undefined;
 const coverPath=[...(explicitCover?[explicitCover]:[]),...[...folderLayout?[folder+'.jpg']:[],'cover.jpg',stem+'.jpg',stem+'.png'].map(x=>join(dir,x))].find(existsSync);
 const tags=Array.isArray(info?.tags)?info.tags.filter((t:unknown):t is string=>typeof t==='string'&&Boolean(t.trim())):[];
 return {source:label,folder,title,hasMp4:true,mp4Path:path,mp4SizeBytes:stat.size,updatedAt:stat.mtime.toISOString(),
  hasCover:Boolean(coverPath),coverPath,receipt,published,
  fixedDeclaration:typeof info?.declaration==='string'?info.declaration:(source?.declaration??''),
  fixedPartition:(typeof info?.partition==='string'&&info.partition.trim())||source?.partition||'知识',
  fixedTags:tags.length?tags:(source?.tags??['Nomos','地图','地理']),
  defaultDescription:(typeof info?.description==='string'&&info.description.trim())||title};
}
export async function listVideos(runtime:string,modes:ToolModes){
 const results=new Map<string,Video>();
 async function scan(source:Source,label:string,projectFolder=false){
  const entries=await readdir(source.dir,{withFileTypes:true}).catch(error=>{
   if(error.code==='ENOENT')return [];
   throw error;
  });
  const add=async(path:string)=>{
   const item=await describe(runtime,path,label,source,projectFolder);
   if(item)results.set(path,item);
  };
  for(const entry of entries){
   if(entry.name.startsWith('.'))continue;
   const path=join(source.dir,entry.name);
   if(source.layout==='folders'&&entry.isDirectory()){
    const named=join(path,entry.name+'.mp4');
    await add(existsSync(named)?named:join(path,'combined.mp4'));
   }else if(source.layout==='projects'&&entry.isDirectory()){
    await scan({...source,layout:'files',dir:path},label,true);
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
 if(config.videoPath){
  const path=resolve(config.videoPath);
  const item=videos.find(x=>x.mp4Path===path)??await describe(runtime,path,'本机');
  if(item&&(!config.folder||config.folder===item.folder||config.folder===basename(dirname(path))))return item;
 }else if(config.folder){
  const items=videos.filter(x=>x.folder===config.folder);
  if(items.length>1)throw Error('有同名成片，请使用 videoPath 选择');
  if(items[0])return items[0];
 }
 throw Error('请指定已有 MP4 文件 videoPath 或导出目录名 folder');
}
