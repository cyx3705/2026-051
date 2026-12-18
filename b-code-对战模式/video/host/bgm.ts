/* Catalog, mandatory pre-listen audition ledger/previewer, timeline resolver, and FFmpeg soundtrack mixer for the shared NomosData library. */
import {musicLibrary,previewAudio,probeAudioDuration,runCmd,type BgmTrackInfo} from '../../../b-code-共享曲库/server/music-library.js';
export {probeAudioDuration,type BgmTrackInfo};
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import type {BattleMusicCue,MusicFadeCurve} from '../contracts/battle-script.js';
import {BGM,RUNTIME} from '../../host/src/paths.js';

export const {listBgmCatalog,resolveBgmTrack}=musicLibrary(BGM);

export interface BgmEnergyBucket {
 startSec:number;
 endSec:number;
 rmsDb:number;
 peakDb:number;
}

export interface BgmAuditionResult {
 track:string;
 sourcePath:string;
 previewPath:string;
 sourceDurationSec:number;
 listenedRange:[number,number];
 allAuditionedRanges:[number,number][];
 info:BgmTrackInfo;
 energyProfile:BgmEnergyBucket[];
 recommendedClips:Array<{startSec:number;endSec:number;avgRmsDb:number;note:string}>;
 audioBase64?:string;
}

export interface ResolvedAudioSegment {
 id:string;
 relPath:string;
 absPath:string;
 startT:number;
 endT:number;
 clipStart:number;
 fadeIn:number;
 fadeOut:number;
 curve:MusicFadeCurve;
 volume:number;
 loop:boolean;
 sourceDuration:number;
}

export const MAX_AUDITION_DURATION_SEC=180;

function clamp(v:number,min:number,max:number):number{
 return Math.max(min,Math.min(max,v));
}

export async function analyzeEnergyProfile(absPath:string,totalDuration:number,bucketSec=5,signal?:AbortSignal):Promise<{
 energyProfile:BgmEnergyBucket[];
 recommendedClips:Array<{startSec:number;endSec:number;avgRmsDb:number;note:string}>;
}>{
 const sr=4000;
 const {stdout}=await runCmd('ffmpeg',[
  '-hide_banner','-loglevel','error','-i',absPath,
  '-vn','-ac','1','-ar',String(sr),'-f','f32le','pipe:1'
 ],signal);
 const sampleCount=Math.floor(stdout.byteLength/4);
 const samplesPerBucket=sr*bucketSec;
 const buckets:BgmEnergyBucket[]=[];
 for(let offset=0,bIdx=0;offset<sampleCount;offset+=samplesPerBucket,bIdx++){
  const endIdx=Math.min(sampleCount,offset+samplesPerBucket);
  let sumSq=0,peak=0;
  for(let i=offset;i<endIdx;i++){
   const v=Math.abs(stdout.readFloatLE(i*4));
   sumSq+=v*v;
   if(v>peak)peak=v;
  }
  const n=Math.max(1,endIdx-offset);
  const rms=Math.sqrt(sumSq/n);
  const rmsDb=rms>1e-6?Number((20*Math.log10(rms)).toFixed(1)):-90;
  const peakDb=peak>1e-6?Number((20*Math.log10(peak)).toFixed(1)):-90;
  buckets.push({
   startSec:Number((bIdx*bucketSec).toFixed(1)),
   endSec:Number(Math.min(totalDuration,(bIdx+1)*bucketSec).toFixed(1)),
   rmsDb,
   peakDb
  });
 }

 const windowBuckets=Math.min(Math.max(2,Math.round(25/bucketSec)),Math.max(1,buckets.length));
 const windows:Array<{startSec:number;endSec:number;avgRmsDb:number}>=[];
 for(let i=0;i+windowBuckets<=buckets.length;i++){
  let sum=0;
  for(let j=0;j<windowBuckets;j++)sum+=buckets[i+j].rmsDb;
  windows.push({
   startSec:buckets[i].startSec,
   endSec:buckets[i+windowBuckets-1].endSec,
   avgRmsDb:Number((sum/windowBuckets).toFixed(1))
  });
 }
 windows.sort((a,b)=>b.avgRmsDb-a.avgRmsDb);
 const picked:Array<{startSec:number;endSec:number;avgRmsDb:number;note:string}>=[];
 for(const w of windows){
  if(picked.some(p=>Math.abs(p.startSec-w.startSec)<20))continue;
  picked.push({
   ...w,
   note:picked.length===0?'主高潮推荐片段（先用 nomos_listen_bgm 试听该段再截取嵌入）':'备选强节奏片段'
  });
  if(picked.length>=3)break;
 }
 return{energyProfile:buckets,recommendedClips:picked};
}

function mergeRanges(ranges:[number,number][]):[number,number][]{
 if(!ranges.length)return [];
 const sorted=[...ranges]
  .filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>a)
  .sort((x,y)=>x[0]-y[0]);
 if(!sorted.length)return [];
 const merged:[number,number][]=[[sorted[0][0],sorted[0][1]]];
 for(let i=1;i<sorted.length;i++){
  const [a,b]=sorted[i];
  const last=merged[merged.length-1];
  if(a<=last[1]+0.5)last[1]=Math.max(last[1],b);
  else merged.push([a,b]);
 }
 return merged.map(([a,b])=>[Number(a.toFixed(2)),Number(b.toFixed(2))]);
}

export class BgmAuditionLedger {
 private map:Record<string,[number,number][]>={};
 constructor(private persistPath:string=join(RUNTIME,'director','audition-ledger.json')){
  this.loadSync();
 }

 private loadSync(){
  try{
   if(existsSync(this.persistPath)){
    const raw=JSON.parse(readFileSync(this.persistPath,'utf8')) as Record<string,[number,number][]>;
    if(raw&&typeof raw==='object'){
     for(const [k,v] of Object.entries(raw)){
      if(Array.isArray(v))this.map[k]=mergeRanges(v);
     }
    }
   }
  }catch{}
 }

 private saveSync(){
  try{
   mkdirSync(resolve(this.persistPath,'..'),{recursive:true});
   writeFileSync(this.persistPath,JSON.stringify(this.map,null,2),'utf8');
  }catch{}
 }

 record(relPath:string,startSec:number,endSec:number):[number,number][]{
  const cur=this.map[relPath]||[];
  cur.push([Math.max(0,startSec),Math.max(startSec,endSec)]);
  this.map[relPath]=mergeRanges(cur);
  this.saveSync();
  return this.getRanges(relPath);
 }

 getRanges(relPath:string):[number,number][]{
  return (this.map[relPath]||[]).map(([a,b])=>[a,b]);
 }

 clear(relPath?:string){
  if(relPath)delete this.map[relPath];
  else this.map={};
  this.saveSync();
 }

 assertAuditioned(relPath:string,clipStart:number,playDuration:number|undefined,sourceDuration:number){
  const safeStart=clamp(clipStart,0,Math.max(0,sourceDuration-1));
  const reqEnd=playDuration!==undefined&&playDuration>0
   ?Math.min(sourceDuration,safeStart+playDuration)
   :Math.min(sourceDuration,safeStart+Math.min(15,Math.max(5,sourceDuration-safeStart)));
  const ranges=this.getRanges(relPath);
  const covered=ranges.some(([a,b])=>a<=safeStart+1.0&&b>=reqEnd-1.0);
  if(!covered){
   const suggestDur=Math.max(15,Math.min(MAX_AUDITION_DURATION_SEC,Math.ceil(reqEnd-safeStart)));
   const heardStr=ranges.length?ranges.map(([a,b])=>`[${a.toFixed(1)}s, ${b.toFixed(1)}s]`).join('、'):'无试听记录';
   throw Error(
    `插入/截断前必须先试听目标音轨 "${relPath}" 对应片段 [${safeStart.toFixed(1)}s, ${reqEnd.toFixed(1)}s]（当前已试听区间：${heardStr}）。`+
    `请先调用 nomos_listen_bgm({ track: ${JSON.stringify(relPath)}, startSec: ${Math.floor(safeStart)}, durationSec: ${suggestDur} }) 听完该段音色与节奏，再截断并嵌入。`
   );
  }
 }
}

export async function auditionBgmTrack(
 params:{track:string;startSec?:number;durationSec?:number;full?:boolean;mode?:'segment'|'climax';includeAudio?:boolean},
 ledger:BgmAuditionLedger,
 signal?:AbortSignal
):Promise<BgmAuditionResult>{
 const {relPath,absPath,info}=await resolveBgmTrack(params.track);
 const sourceDurationSec=await probeAudioDuration(absPath,signal);
 const {energyProfile,recommendedClips}=await analyzeEnergyProfile(absPath,sourceDurationSec,5,signal);
 const defaultStart=params.full?0:(params.mode==='climax'&&recommendedClips.length?recommendedClips[0].startSec:0);
 const startSec=clamp(Number(params.startSec??defaultStart)||0,0,Math.max(0,sourceDurationSec-1));
 const maxRemain=Math.max(1,sourceDurationSec-startSec);
 const requestedDur=params.full?maxRemain:Number(params.durationSec??45)||45;
 const durSec=clamp(requestedDur,Math.min(5,maxRemain),Math.min(MAX_AUDITION_DURATION_SEC,maxRemain));
 const listenEnd=Number(Math.min(sourceDurationSec,startSec+durSec).toFixed(2));

 const dir=join(RUNTIME,'director');
 await mkdir(dir,{recursive:true});
 const previewPath=join(dir,'audition-preview.mp3');
 const preview=await previewAudio(absPath,startSec,durSec,signal);
 await writeFile(previewPath,preview);
 const allAuditionedRanges=ledger.record(relPath,startSec,listenEnd);
 const includeAudio=params.includeAudio!==false;
 const audioBase64=includeAudio?preview.toString('base64'):undefined;
 const clippedProfile=energyProfile.filter(b=>b.endSec>=startSec-5&&b.startSec<=listenEnd+5);
 const compactProfile=clippedProfile.length?clippedProfile:energyProfile.slice(0,12);

 return{
  track:relPath,
  sourcePath:absPath,
  previewPath,
  sourceDurationSec:Number(sourceDurationSec.toFixed(2)),
  listenedRange:[Number(startSec.toFixed(2)),listenEnd],
  allAuditionedRanges,
  info:{...info,durationSec:Number(sourceDurationSec.toFixed(2)),auditionedRanges:allAuditionedRanges},
  energyProfile:compactProfile,
  recommendedClips,
  ...(audioBase64?{audioBase64}:{})
 };
}

interface InternalSegment extends ResolvedAudioSegment {
 openEnded:boolean;
 maxNaturalEnd:number;
}

export function resolveMusicTimeline(
 cues:BattleMusicCue[],
 totalVideoDuration:number,
 opts:{startOffset?:number;introDuration?:number;trackDurations:Record<string,number>}
):ResolvedAudioSegment[]{
 if(!cues.length||totalVideoDuration<=0)return [];
 const startOffset=Math.max(0,opts.startOffset??0);
 const introDuration=Math.max(0,opts.introDuration??0);
 const ordered=[...cues].sort((a,b)=>a.time!==b.time?a.time-b.time:(a.kind==='silence'&&b.kind==='play'?-1:a.kind==='play'&&b.kind==='silence'?1:a.id.localeCompare(b.id)));

 const segments:InternalSegment[]=[];
 for(const cue of ordered){
  const videoT=cue.anchor==='intro'
   ?(introDuration>0?cue.time:cue.time-startOffset-6.8)
   :introDuration+(cue.time-startOffset);

  if(cue.kind==='silence'){
   const fadeOut=clamp(cue.fadeOut??2.0,0,15);
   const stopAt=videoT+fadeOut;
   for(const seg of segments){
    if(seg.endT>videoT&&seg.startT<stopAt){
     seg.endT=Math.min(seg.endT,stopAt);
     seg.fadeOut=Math.min(fadeOut,Math.max(0,seg.endT-seg.startT));
     if(cue.curve)seg.curve=cue.curve;
     seg.openEnded=false;
    }
   }
   continue;
  }

  if(!cue.track)continue;
  const relPath=cue.track.replace(/\\/g,'/');
  const sourceDuration=opts.trackDurations[relPath]??180;
  const rawClipStart=Math.max(0,cue.clipStart??0);
  const clipStart=sourceDuration>0?Math.min(rawClipStart,Math.max(0,sourceDuration-0.1)):0;
  const fadeIn=clamp(cue.fadeIn??2.0,0,15);
  const fadeOut=clamp(cue.fadeOut??2.5,0,15);
  const loop=Boolean(cue.loop);
  const curve:MusicFadeCurve=cue.curve??'qsin';
  const volume=clamp(cue.volume??0.85,0.05,2.0);

  // Always truncate any active previous track before the new track enters (zero overlap)
  for(const prev of segments){
   if(prev.endT<=videoT)continue;
   prev.endT=Math.max(prev.startT,Math.min(prev.endT,videoT));
   prev.fadeOut=Math.min(prev.fadeOut,Math.max(0,prev.endT-prev.startT));
   prev.openEnded=false;
  }

  const maxAvailFromClip=loop?totalVideoDuration:Math.max(0,sourceDuration-clipStart);
  const explicitDur=cue.duration!==undefined&&cue.duration>0?cue.duration:undefined;
  const openEnded=explicitDur===undefined;
  const playSpan=explicitDur!==undefined?Math.min(explicitDur,loop?explicitDur:maxAvailFromClip):maxAvailFromClip;
  const naturalEnd=Math.min(totalVideoDuration,videoT+playSpan);

  if(naturalEnd<=0||videoT>=totalVideoDuration)continue;
  let segStart=videoT;
  let segClipStart=clipStart;
  let segFadeIn=fadeIn;
  if(segStart<0){
   const sliced=-segStart;
   segStart=0;
   segClipStart=loop&&sourceDuration>0?((segClipStart+sliced)%sourceDuration):(segClipStart+sliced);
   segFadeIn=Math.max(0,segFadeIn-sliced);
  }
  const actualDur=naturalEnd-segStart;
  if(actualDur<=0.05)continue;

  segments.push({
   id:cue.id,
   relPath,
   absPath:resolve(BGM,relPath),
   startT:Number(segStart.toFixed(3)),
   endT:Number(naturalEnd.toFixed(3)),
   clipStart:Number(segClipStart.toFixed(3)),
   fadeIn:Number(segFadeIn.toFixed(3)),
   fadeOut:Number(fadeOut.toFixed(3)),
   curve,
   volume:Number(volume.toFixed(3)),
   loop,
   sourceDuration,
   openEnded,
   maxNaturalEnd:Number(Math.min(totalVideoDuration,videoT+maxAvailFromClip).toFixed(3))
  });
 }

 const finalized:ResolvedAudioSegment[]=[];
 for(const s of segments){
  const dur=s.endT-s.startT;
  if(dur<=0.05)continue;
  let fi=Math.max(0,s.fadeIn);
  let fo=Math.max(0,s.fadeOut);
  if(fi+fo>dur){
   const scale=dur/(fi+fo);
   fi=Number((fi*scale).toFixed(3));
   fo=Number((fo*scale).toFixed(3));
  }
  finalized.push({
   id:s.id,
   relPath:s.relPath,
   absPath:s.absPath,
   startT:Number(s.startT.toFixed(3)),
   endT:Number(s.endT.toFixed(3)),
   clipStart:s.clipStart,
   fadeIn:fi,
   fadeOut:fo,
   curve:s.curve,
   volume:s.volume,
   loop:s.loop,
   sourceDuration:s.sourceDuration
  });
 }
 return finalized;
}

export function buildSoundtrackFilterComplex(segments:ResolvedAudioSegment[],totalVideoDuration:number):{
 inputArgs:string[];
 filterComplex:string;
}{
 const durStr=Math.max(0.1,totalVideoDuration).toFixed(3);
 const inputArgs:string[]=[];
 const filters:string[]=[`anullsrc=r=44100:cl=stereo,atrim=duration=${durStr},asetpts=PTS-STARTPTS[base]`];
 const labels:string[]=['[base]'];

 segments.forEach((seg,idx)=>{
  const playDur=Math.max(0.05,seg.endT-seg.startT);
  const playStr=playDur.toFixed(3);
  if(seg.loop&&playDur>Math.max(0.1,seg.sourceDuration-seg.clipStart)){
   inputArgs.push('-stream_loop','-1');
  }
  if(seg.clipStart>0&&!(seg.loop&&playDur>Math.max(0.1,seg.sourceDuration-seg.clipStart))){
   inputArgs.push('-ss',seg.clipStart.toFixed(3),'-t',playStr,'-i',seg.absPath);
  }else{
   inputArgs.push('-i',seg.absPath);
  }

  const chain:string[]=[];
  if(seg.clipStart>0&&seg.loop&&playDur>Math.max(0.1,seg.sourceDuration-seg.clipStart)){
   chain.push(`atrim=start=${seg.clipStart.toFixed(3)}:duration=${playStr}`);
  }else{
   chain.push(`atrim=duration=${playStr}`);
  }
  chain.push('asetpts=PTS-STARTPTS','aresample=44100','aformat=sample_fmts=fltp:channel_layouts=stereo');
  if(seg.fadeIn>0.02){
   chain.push(`afade=t=in:st=0:d=${seg.fadeIn.toFixed(3)}:curve=${seg.curve}`);
  }
  if(seg.fadeOut>0.02){
   const stOut=Math.max(0,playDur-seg.fadeOut);
   chain.push(`afade=t=out:st=${stOut.toFixed(3)}:d=${seg.fadeOut.toFixed(3)}:curve=${seg.curve}`);
  }
  if(Math.abs(seg.volume-1)>1e-3){
   chain.push(`volume=${seg.volume.toFixed(3)}`);
  }
  const delayMs=Math.round(seg.startT*1000);
  if(delayMs>0){
   chain.push(`adelay=${delayMs}|${delayMs}`);
  }
  const outLabel=`[s${idx}]`;
  filters.push(`[${idx}:a]${chain.join(',')}${outLabel}`);
  labels.push(outLabel);
 });

 if(segments.length===0){
  filters.push('[base]anull[aout]');
 }else{
  filters.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`);
 }
 return{inputArgs,filterComplex:filters.join(';')};
}

export async function renderBattleSoundtrack(
 cues:BattleMusicCue[],
 outPath:string,
 opts:{totalVideoDuration:number;startOffset?:number;introDuration?:number;format?:'aac'|'mp3'},
 signal?:AbortSignal
):Promise<{segments:ResolvedAudioSegment[];outputPath:string}>{
 const trackDurations:Record<string,number>={};
 for(const cue of cues){
  if(cue.kind!=='play'||!cue.track)continue;
  const rel=cue.track.replace(/\\/g,'/');
  if(trackDurations[rel]!==undefined)continue;
  const {relPath,absPath}=await resolveBgmTrack(rel);
  const dur=await probeAudioDuration(absPath,signal);
  trackDurations[rel]=dur;
  trackDurations[relPath]=dur;
 }
 const segments=resolveMusicTimeline(cues,opts.totalVideoDuration,{
  startOffset:opts.startOffset,
  introDuration:opts.introDuration,
  trackDurations
 });
 const {inputArgs,filterComplex}=buildSoundtrackFilterComplex(segments,opts.totalVideoDuration);
 await mkdir(resolve(outPath,'..'),{recursive:true});
 const fmt=opts.format==='mp3'
  ?['-c:a','libmp3lame','-b:a','192k','-ar','44100','-ac','2']
  :['-c:a','aac','-b:a','192k','-ar','44100','-ac','2'];
 await runCmd('ffmpeg',[
  '-hide_banner','-loglevel','error','-y',
  ...inputArgs,
  '-filter_complex',filterComplex,
  '-map','[aout]',
  ...fmt,
  outPath
 ],signal);
 return{segments,outputPath:outPath};
}
