import {scratchDirectory} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';
import {randomUUID} from 'node:crypto';
import {rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {NOMOS_RENDER_URL} from './paths.js';

// Only the host can turn an audition ID into a source file.
export async function readMusicClip(clipId:unknown,signal?:AbortSignal){
 if(typeof clipId!=='string'||!/^([a-f0-9]{8})-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(clipId))throw Error('试听编号无效');
 const timeout=AbortSignal.timeout(30000);
 const r=await fetch(NOMOS_RENDER_URL+'/host/music/'+clipId,{redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
 const name=r.headers.get('x-nomos-track');
 if(!r.ok||!name)throw Error('试听已失效，请重新试听并添加配乐（nomos_music listen）');
 const start=Number(r.headers.get('x-nomos-start')??NaN),total=Number(r.headers.get('x-nomos-duration'));
 if(!Number.isFinite(start)||start<0||!Number.isFinite(total)||start>=total)throw Error('音乐起点或时长无效');
 const data=Buffer.from(await r.arrayBuffer());
 if(!data.length)throw Error('音频为空');
 return {data,track:decodeURIComponent(name),start,total};
}

export async function withHistoryMusic<T>(clipId:unknown,offset:number,signal:AbortSignal,
 render:(music?:{file:string;start:number;track:string})=>Promise<T>){
 if(clipId===undefined)return render();
 const {data,track,start,total}=await readMusicClip(clipId,signal);
 const file=join(scratchDirectory(),'nomos-history-'+randomUUID()+'.audio');
 try{
  await writeFile(file,data,{flag:'wx',signal});
  return await render({file,start:(start+offset)%total,track});
 }finally{await rm(file,{force:true});}
}
