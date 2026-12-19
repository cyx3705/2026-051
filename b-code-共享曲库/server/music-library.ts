// Local music catalog shared by the host and its video modes.
import {spawn} from 'node:child_process';
import {existsSync,realpathSync} from 'node:fs';
import {readdir,readFile} from 'node:fs/promises';
import {basename,extname,isAbsolute,join,relative,resolve,sep} from 'node:path';

export interface BgmTrackInfo {
 shortRef?:string;
 relPath:string;
 file:string;
 collection:'country'|'ambient'|'other';
 iso3?:string;
 countryZh?:string;
 countryEn?:string;
 category?:string;
 titleZh?:string;
 durationSec?:number;
 sizeBytes?:number;
 license?:string;
 artist?:string;
 auditionedRanges?:[number,number][];
}

const AUDIO_EXTS=new Set(['.mp3','.wav','.ogg','.flac','.m4a','.opus']);
export function runCmd(cmd:string,args:string[],signal?:AbortSignal):Promise<{stdout:Buffer;stderr:string}>{
 return new Promise((resolvePromise,rejectPromise)=>{
  const child=spawn(cmd,args,{windowsHide:true,signal,stdio:['ignore','pipe','pipe']});
  const chunks:Buffer[]=[];
  let err='';
  child.stdout.on('data',(b:Buffer)=>chunks.push(b));
  child.stderr.on('data',(b:Buffer)=>{err=(err+b.toString('utf8')).slice(-12000);});
  child.once('error',rejectPromise);
  child.once('close',code=>{
   if(code!==0)rejectPromise(Error(err.trim()||`${cmd} exited with code ${code}`));
   else resolvePromise({stdout:Buffer.concat(chunks),stderr:err});
  });
 });
}

export async function probeAudioDuration(absPath:string,signal?:AbortSignal):Promise<number>{
 const {stdout}=await runCmd('ffprobe',[
  '-v','error','-select_streams','a:0',
  '-show_entries','format=duration',
  '-of','json',absPath
 ],signal);
 const info=JSON.parse(stdout.toString('utf8')) as {format?:{duration?:string}};
 const dur=Number(info.format?.duration);
 if(!Number.isFinite(dur)||dur<=0)throw Error(`无法读取音频时长: ${basename(absPath)}`);
 return dur;
}

interface CountryIndexTrack {
 file:string;
 iso3?:string;
 countryZh?:string;
 countryEn?:string;
 category?:string;
 titleZh?:string;
 durationSec?:number;
 sizeBytes?:number;
 license?:string;
 artist?:string;
}

export function defaultBgmDir(dataDir:string):string{
 const primary=join(dataDir,'BGM');
 if(existsSync(primary))return primary;
 const sibling=resolve(dataDir,'..','z-BGM');
 if(existsSync(sibling))return sibling;
 try{
  const realSibling=resolve(realpathSync(dataDir),'..','z-BGM');
  if(existsSync(realSibling))return realSibling;
 }catch{}
 return primary;
}

export function musicLibrary(BGM:string){
 async function listBgmCatalog(filter?:{compact?:boolean;country?:string;category?:string;query?:string}):Promise<BgmTrackInfo[]>{
  if(!existsSync(BGM))return [];
  const indexMap=new Map<string,CountryIndexTrack>();
  const idxPath=join(BGM,'国家音乐','index.json');
  if(existsSync(idxPath)){
   try{
    const parsed=JSON.parse(await readFile(idxPath,'utf8')) as {tracks?:CountryIndexTrack[]};
    for(const tr of parsed.tracks||[]){
     if(tr.file)indexMap.set(`国家音乐/${tr.file}`,tr);
    }
   }catch{}
  }

  const items:BgmTrackInfo[]=[];
  async function walk(dir:string){
   const entries=await readdir(dir,{withFileTypes:true});
   for(const e of entries){
    if(e.name.startsWith('.'))continue;
    const abs=join(dir,e.name);
    if(e.isDirectory()){
     await walk(abs);
     continue;
    }
    const ext=extname(e.name).toLowerCase();
    if(!e.isFile()||!AUDIO_EXTS.has(ext))continue;
    const rel=relative(BGM,abs).split(sep).join('/');
    if(rel.startsWith('试听-'))continue;
    const col:BgmTrackInfo['collection']=rel.startsWith('国家音乐/')?'country':rel.startsWith('氛围音乐/')?'ambient':'other';
    const meta=indexMap.get(rel);
    items.push({
     relPath:rel,
     file:e.name,
     collection:col,
     ...(meta?.iso3?{iso3:meta.iso3}:{}),
     ...(meta?.countryZh?{countryZh:meta.countryZh}:{}),
     ...(meta?.countryEn?{countryEn:meta.countryEn}:{}),
     ...(meta?.category?{category:meta.category}:{}),
     ...(meta?.titleZh?{titleZh:meta.titleZh}:{}),
     ...(meta?.durationSec!==undefined?{durationSec:meta.durationSec}:{}),
     ...(meta?.sizeBytes!==undefined?{sizeBytes:meta.sizeBytes}:{}),
     ...(meta?.license?{license:meta.license}:{}),
     ...(meta?.artist?{artist:meta.artist}:{})
    });
   }
  }
  await walk(BGM);
  items.sort((a,b)=>a.relPath.localeCompare(b.relPath,'zh-Hans-CN'));

  if(filter?.compact){
   const seen=new Set<string>(),duplicates=new Set<string>();
   for(const item of items){
    const file=item.file.toLowerCase();
    if(seen.has(file))duplicates.add(file);
    seen.add(file);
   }
   for(const item of items)if(!duplicates.has(item.file.toLowerCase()))item.shortRef=item.file;
  }
  let out=items;
  if(filter?.country){
   const c=filter.country.trim().toLowerCase();
   out=out.filter(x=>
    x.iso3?.toLowerCase()===c||
    x.countryZh?.toLowerCase().includes(c)||
    x.countryEn?.toLowerCase().includes(c)||
    x.relPath.toLowerCase().includes(c)
   );
  }
  if(filter?.category){
   const cat=filter.category.trim().toLowerCase();
   out=out.filter(x=>(x.category||'').toLowerCase()===cat||x.collection===cat);
  }
  if(filter?.query){
   const q=filter.query.trim().toLowerCase();
   out=out.filter(x=>
    x.relPath.toLowerCase().includes(q)||
    (x.titleZh||'').toLowerCase().includes(q)||
    x.iso3?.toLowerCase()===q||
    (x.countryZh||'').toLowerCase().includes(q)||
    (x.countryEn||'').toLowerCase().includes(q)
   );
  }
  return out;
 }

 async function resolveBgmTrack(trackRef:string,tracks?:BgmTrackInfo[]):Promise<{relPath:string;absPath:string;info:BgmTrackInfo}>{
  const raw=String(trackRef||'').trim();
  if(!raw)throw Error('track 不能为空，请传入共享曲库下的相对路径或曲名。');
  if(/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw)||isAbsolute(raw)){
   const normalizedAttempt=resolve(BGM,raw);
   const relFromBgm=relative(BGM,normalizedAttempt);
   if(relFromBgm.startsWith('..')||isAbsolute(relFromBgm)||!existsSync(normalizedAttempt)){
    throw Error(`非法音轨路径 "${trackRef}"：只允许引用共享曲库目录下的音频文件。`);
   }
  }
  const normInput=raw.replace(/\\/g,'/').replace(/^\/+/,'');
  const catalog=tracks??await listBgmCatalog();
  const exactRel=catalog.find(c=>c.relPath.toLowerCase()===normInput.toLowerCase());
  if(exactRel){
   return{relPath:exactRel.relPath,absPath:resolve(BGM,exactRel.relPath),info:exactRel};
  }
  const exactFile=catalog.find(c=>c.file.toLowerCase()===normInput.toLowerCase());
  if(exactFile){
   return{relPath:exactFile.relPath,absPath:resolve(BGM,exactFile.relPath),info:exactFile};
  }
  const noExt=normInput.replace(/\.[^.]+$/,'').toLowerCase();
  const exactStem=catalog.find(c=>c.file.replace(/\.[^.]+$/,'').toLowerCase()===noExt);
  if(exactStem){
   return{relPath:exactStem.relPath,absPath:resolve(BGM,exactStem.relPath),info:exactStem};
  }
  const subs=catalog.filter(c=>c.relPath.toLowerCase().includes(normInput.toLowerCase())||(c.titleZh||'').toLowerCase().includes(normInput.toLowerCase()));
  if(subs.length===1){
   return{relPath:subs[0].relPath,absPath:resolve(BGM,subs[0].relPath),info:subs[0]};
  }
  if(subs.length>1){
   throw Error(`音轨名称 "${trackRef}" 匹配到多首曲目：${subs.slice(0,5).map(s=>s.relPath).join('、')}，请指定更精确的路径或先调用 nomos_music 的 list。`);
  }
  const sample=catalog.slice(0,6).map(s=>s.relPath).join('、');
  throw Error(`未在共享曲库中找到音轨 "${trackRef}"。可先调用 nomos_music 的 list 查看可用曲目（示例：${sample}）。`);
 }


 return {listBgmCatalog,resolveBgmTrack};
}

export async function previewAudio(absPath:string,startSec:number,durationSec:number,signal?:AbortSignal){
 const {stdout}=await runCmd('ffmpeg',[
  '-hide_banner','-loglevel','error','-ss',startSec.toFixed(2),'-t',durationSec.toFixed(2),
  '-i',absPath,'-vn','-c:a','libmp3lame','-b:a','64k','-ar','24000','-ac','1','-f','mp3','pipe:1'
 ],signal);
 if(!stdout.length)throw Error('所选片段没有可试听的音频');
 return stdout;
}
