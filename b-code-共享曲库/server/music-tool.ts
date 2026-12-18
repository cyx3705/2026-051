import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import type {HostTool,ToolDefinition as Tool} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {musicLibrary,previewAudio,probeAudioDuration} from './music-library.js';

const music:Tool={name:'nomos_music',description:'共享曲库。list 查找曲目，listen 试听并返回音频和 clipId，供视频工具选用。',inputSchema:{
 type:'object',required:['action'],additionalProperties:false,properties:{
  action:{enum:['list','listen']},country:{type:'string'},query:{type:'string'},category:{type:'string'},
  track:{type:'string',description:'list 返回的 relPath'},startSec:{type:'number',minimum:0},
  durationSec:{type:'number',minimum:5,maximum:60},offset:{type:'integer',minimum:0}
 }
}};
const text=(data:unknown)=>({type:'text',text:JSON.stringify(data)});

export function createMusicTool(dataDir:string):HostTool {
 const clips=new Map<string,{path:string;track:string;start:number;total:number;expires:number}>();
 function clip(id:string){
  const item=clips.get(id);
  if(item&&item.expires>Date.now())return item;
  clips.delete(id);
 }
 async function play(root:string,args:Record<string,unknown>){
  const library=musicLibrary(root);
  if(args.action==='list'){
   const {country,query,category,offset=0}=args;
   if(typeof offset!=='number'||!Number.isInteger(offset)||offset<0)throw Error('offset 无效');
   const items=await library.listBgmCatalog({country:country?String(country):undefined,query:query?String(query):undefined,category:category?String(category):undefined});
   return {content:[text({total:items.length,tracks:items.slice(offset,offset+20),next:offset+20<items.length?offset+20:undefined})]};
  }
  const {track,startSec=0,durationSec=20}=args;
  if(args.action!=='listen'||typeof track!=='string'||typeof startSec!=='number'||!Number.isFinite(startSec)||startSec<0||
     typeof durationSec!=='number'||!Number.isFinite(durationSec)||durationSec<5||durationSec>60)throw Error('请指定曲目、起点和 5 至 60 秒试听时长');
  const {absPath,relPath,info}=await library.resolveBgmTrack(track);
  const signal=AbortSignal.timeout(30000);
  const total=await probeAudioDuration(absPath,signal);
  if(startSec>=total)throw Error('试听起点超出音轨');
  const audio=await previewAudio(absPath,startSec,Math.min(durationSec,total-startSec),signal);
  const clipId=randomUUID();
  if(clips.size>=128)clips.delete(clips.keys().next().value!);
  clips.set(clipId,{path:absPath,track:relPath,start:startSec,total,expires:Date.now()+3600000});
  return {content:[text({clipId,info,startSec,durationSec:Math.min(total-startSec,durationSec),total,expiresInSeconds:3600}),
   {type:'audio',mimeType:'audio/mpeg',data:audio.toString('base64')}]};
 }
 return {
  definition:music,
  call(args,modes){
   const root=process.env.NOMOS_BGM_DIR||modes.find(m=>m.musicDir)?.musicDir||join(dataDir,'BGM');
   return play(root,args);
  },
  resource:{
   prefix:'/host/music/',missing:'试听已失效',
   resolve(token){
    const item=clip(token);
    if(!item)return;
    return {path:item.path,headers:{
     'X-Nomos-Track':encodeURIComponent(item.track),
     'X-Nomos-Start':String(item.start),
     'X-Nomos-Duration':String(item.total),
    }};
   },
  },
 };
}
