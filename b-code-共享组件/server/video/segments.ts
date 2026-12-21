import {availableParallelism} from 'node:os';
import {openTransfer} from './transfer.js';
import {existsSync} from 'node:fs';
import {rm,rmdir,mkdir,readFile,readdir,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {loadRenderPage,graphicsArgs} from './browser.js';
import {openVideoSink,run,resolveFallbackEncoderArgs,validateVideo} from './encoder.js';
import {createLaneEncoder} from './lane-encoder.js';
import {availableMiB,planExportMemory,retryExportMemory} from './memory.js';
import type {FrameConfig,VideoRenderAPI,LanePage,LaneBrowser,LaneHandle,SegmentOptions,SegmentReport} from './segment-types.js';

function check(signal:AbortSignal){signal.throwIfAborted();}

async function renameWithRetry(fromPath:string,toPath:string){
 for(let attempt=0;attempt<10;attempt++){
  try{await rename(fromPath,toPath);return;}
  catch(err:unknown){
   const code=(err as NodeJS.ErrnoException)?.code;
   if(attempt===9||(code!=='EBUSY'&&code!=='EPERM'&&code!=='EACCES'))throw err;
   await new Promise(r=>setTimeout(r,150*(attempt+1)));
  }
 }
}

export function capWorkersForVram(requestedWorkers:number,freeMiB:number|null,pixels:number):number{
 if(freeMiB===null||!Number.isFinite(freeMiB)||pixels<2560*1440)return requestedWorkers;
 if(freeMiB<5*1024)return Math.min(requestedWorkers,1);
 if(freeMiB<7*1024)return Math.min(requestedWorkers,2);
 if(freeMiB<8704)return Math.min(requestedWorkers,3);
 return requestedWorkers;
}

// This host-local ceiling is calibrated for an output format. Short clips and low-memory
// runs can still choose fewer pages; an explicitly requested lane count takes precedence.
export function calibratedWorkerCeiling(profile:unknown,width:number,height:number,fps:number){
 const p=profile as {width?:number;height?:number;fps?:number;maxWorkers?:number}|null;
 if(p?.width!==width||p.height!==height||p.fps!==fps)return undefined;
 const limit=p.maxWorkers;
 return typeof limit==='number'&&Number.isInteger(limit)&&limit>=1&&limit<=4?limit:undefined;
}

export function exportSegmentFrames(frames:number,fps:number):number[]{
 if(!frames)return [0];
 // Checkpoint the video every ten seconds or less. Independent of encoder
 // lanes, scene events and available VRAM, so retries keep the same files.
 const count=Math.max(Math.ceil(frames/(fps*10)),frames>=240?4:1);
 return Array.from({length:count+1},(_,index)=>Math.round(index*frames/count));
}

// Segments stay intact. Only the boundaries between contiguous render lanes move.
export function exportLaneCuts(segments:{name:string;count:number}[],workers:number,report?:SegmentReport){
 const prior=new Map((report?.clips??[]).map(clip=>[clip.file,clip]));
 const measured=report?.timing?.workers===workers&&prior.size===segments.length&&segments.every(seg=>{
  const clip=prior.get(seg.name);
  return clip?.frames===seg.count&&Number.isFinite(clip.elapsedMs)&&clip.elapsedMs!>0;
 });
 const prefix=[0];
 for(const seg of segments)prefix.push(prefix[prefix.length-1]+(measured?prior.get(seg.name)!.elapsedMs!:seg.count));
 const total=prefix[prefix.length-1];
 // Later lanes replay a longer prefix before their first frame. Cap the estimate
 // so a machine stall in the reference cannot leave a lane with almost no work.
 const warmup=measured&&Number.isFinite(report?.timing?.prefixMs)
  ?Math.max(0,Math.min(report!.timing!.prefixMs,total/(2*workers))):0;
 const cuts=[0];
 for(let i=1;i<workers;i++){
  const target=total*i/workers+warmup*i*(workers-i)/(2*(workers-1));
  const limit=segments.length-(workers-i);
  let cut=cuts[i-1]+1;
  while(cut<limit&&Math.abs(prefix[cut+1]-target)<Math.abs(prefix[cut]-target))cut++;
  cuts.push(cut);
 }
 return [...cuts,segments.length];
}

// Runs in the render page. A verified clip can rebuild display history without reading pixels back.
async function renderRawFrames({seg,frame,start,endTime,fps,chunkUrl}:{
 seg:{begin:number;count:number;isIntro:boolean;isOutro?:boolean};frame:FrameConfig;start:number;endTime?:number;fps:number;chunkUrl?:string;
}){
 const api=(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender;
 for(let i=0;i<seg.count;i++){
  if(seg.isIntro)await api.renderIntroAt?.(i/fps,frame);
  else if(seg.isOutro)await api.renderOutroAt?.(i/fps,frame,endTime);
  else await api.renderAt(start+(seg.begin+i)/fps,frame,i+1<seg.count?start+(seg.begin+i+1)/fps:undefined);
  if(!chunkUrl)continue;
  const canvas=document.getElementById('renderSurface') as HTMLCanvasElement;
  const pixels=canvas.getContext('2d')!.getImageData(0,0,frame.width,frame.height);
  const response=await fetch(chunkUrl,{method:'POST',body:new Blob([pixels.data])});
  if(!response.ok)throw Error('Frame upload failed: '+response.status);
 }
}

/** Stateful timelines with replay, checked segments and optional hardware encoding.
 * All project staging, business data, audio composition and cover artwork are callbacks.
 */
export async function exportSegmentedVideo<Page extends LanePage,Music>(options:SegmentOptions<Page,Music>,
 signal:AbortSignal,progress:(fraction:number,message:string)=>void){
 const {width,height,fps,start,duration,includeIntro,includeOutro,exportStarted,modeId,identity,title,
  renderUrl,payloadUrl,appearance,baseView,runtime:RUNTIME,folder,final,targetCover,record,timingReport,
  save,hashFile,launchRenderBrowser,coverPathFor4x3,afterVideo,prepareCover}=options;
 signal.throwIfAborted();
 if(![start,duration,width,height,fps].every(Number.isFinite)||start<0||duration<=0||
  ![width,height].every(n=>Number.isInteger(n)&&n>=16&&n<=4096&&n%2===0)||
  !Number.isInteger(fps)||fps<1||fps>120||
  (options.workers!==undefined&&(!Number.isInteger(options.workers)||options.workers<1||options.workers>9)))throw Error('Invalid export settings');
 const endTime=start+duration;
 const simTotal=Math.round(duration*fps),indices=exportSegmentFrames(simTotal,fps);
 if(simTotal===0&&!includeIntro)throw Error('Export duration is shorter than one frame');
 const browserArgs=graphicsArgs(true);
 if(process.platform==='win32')browserArgs.push('--log-file='+join(RUNTIME,'chromium-export.log'));
 const work=join(folder,'.render-parts');
 const pendingCover=join(work,'cover.pending.jpg');
 const listPath=join(work,'clips.txt');
 const hasMusic=Boolean(options.soundtrack);
 const audioPartial=join(work,'combined.audio.m4a');
 async function cleanup(){
  for(const clip of record.clips){
   if(!/^clip-(?:intro|outro|[0-9]+)\.mp4$/.test(clip.file))throw Error('Invalid segment name');
   await rm(join(work,clip.file),{force:true});
  }
  await rm(join(work,'combined.video.mp4'),{force:true}); // Intermediate left by earlier exporters.
  await rm(audioPartial,{force:true});
  await rm(pendingCover,{force:true});
  await rm(coverPathFor4x3(pendingCover),{force:true});
  await rm(listPath,{force:true});
  const workFiles=await readdir(work).catch(e=>{if(e.code!=='ENOENT')throw e;return [];});
  for(const file of workFiles)if(/^checkpoint-\d+\.bin(?:\.tmp)?$/.test(file))await rm(join(work,file),{force:true});
  await rmdir(work).catch(e=>{if(e.code!=='ENOENT'&&e.code!=='ENOTEMPTY')throw e;});
 }
 const validate=(file:string,frames:number,decode:boolean,requireAudio=false)=>
  validateVideo(options,signal,file,frames,decode,requireAudio);
 if(record.completedFrames&&existsSync(final)){
  record.streams=await validate(final,record.completedFrames,true,hasMusic);await save();await cleanup();await afterVideo?.(final);progress(1,'Completed');return final;
 }
 await mkdir(work,{recursive:true});
 const desired=Math.max(1,Math.min(4,Math.floor(availableParallelism()/4)));
 const envWorkers=Number(process.env.NOMOS_EXPORT_WORKERS);
 const override=options.workers??(Number.isInteger(envWorkers)&&envWorkers>=1&&envWorkers<=4?envWorkers:undefined);
 // Additional pages each initialize their own GIS/GPU data and replay the simulation prefix.
 const pagesForLength=simTotal<=240?1:Math.max(2,Math.ceil(simTotal/360));
 let requestedWorkers=Math.min(Math.max(1,simTotal),override??Math.min(desired,pagesForLength));
 if(override===undefined&&requestedWorkers>1){
  const profile=await readFile(join(RUNTIME,'export-worker-profile.json'),'utf8').then(text=>JSON.parse(text)).catch(()=>null);
  requestedWorkers=Math.min(requestedWorkers,calibratedWorkerCeiling(profile,width,height,fps)??requestedWorkers);
 }
 if(override===undefined&&requestedWorkers>1&&width*height>=2560*1440&&process.platform==='win32'){
  // Cap parallel 1440p WebGL2/NVENC pages according to available GPU VRAM.
  const probeSignal=AbortSignal.any([signal,AbortSignal.timeout(2500)]);
  const freeMiB=await run('nvidia-smi',['--query-gpu=memory.free','--format=csv,noheader,nounits'],probeSignal).catch(()=>'');
  check(signal);
  const parsedFree=/^\d+$/.test(freeMiB.trim())?Number(freeMiB.trim()):null;
  requestedWorkers=capWorkersForVram(requestedWorkers,parsedFree,width*height);
 }
 const maxLanes=Math.min(requestedWorkers,Math.max(1,indices.length-1+Number(includeIntro)));
 let memory=planExportMemory(maxLanes,width*height,start+duration);
 const workers=memory.workers;
 const laneBrowsers:Promise<LaneBrowser<Page>>[]=[];
 const closeLaneBrowsers=()=>Promise.allSettled(laneBrowsers.map(async launch=>(await launch).close()));
 let coverPage:Page|undefined;
 let releaseCoverLane:(()=>void)|undefined;
 function closeCoverLane(){
  releaseCoverLane?.();
  releaseCoverLane=undefined;
 }
 let preparingCover:Promise<{coverPath4x3?:string}|undefined>|undefined;
 const stopBrowser=()=>{void closeLaneBrowsers();};
 signal.addEventListener('abort',stopBrowser,{once:true});
 let doneFrames=0,total=0,activeWorkers=workers;
 const audioController=new AbortController();
 let soundtrack:Promise<Music[]>|undefined;
  const timing:NonNullable<SegmentReport['timing']>=record.timing={workers,prefixMs:0,checkpointsSaved:0,checkpointsRestored:0,
   frameSegments:indices.length-1,segments:{...record.timing?.segments}};
  const checkpointFile=(at:number)=>join(work,'checkpoint-'+at+'.bin');
  const checkpointIdentity=Buffer.from(identity,'hex');
  const savedCheckpoints=new Set((await readdir(work))
   .filter(name=>/^checkpoint-\d+\.bin$/.test(name))
   .map(name=>Number(name.slice(11,-4))));
  const checkpointGates=new Map<number,{ready:Promise<boolean>;publish:(saved:boolean)=>void}>();
  function checkpointGate(at:number){
   let gate=checkpointGates.get(at);
   if(!gate){
    let publish!:(saved:boolean)=>void;
    const ready=new Promise<boolean>(resolve=>{publish=resolve;});
    gate={ready,publish};checkpointGates.set(at,gate);
   }
   return gate;
  }
  async function readCheckpoint(at:number):Promise<Buffer|null>{
   try{
    const saved=await readFile(checkpointFile(at)),offset=checkpointIdentity.length;
    return saved.length>offset+4&&saved.subarray(0,offset).equals(checkpointIdentity)&&saved.readUInt32LE(offset)===at
     ?saved.subarray(offset+4):null;
   }catch{return null;}
  }
 let pendingSave=Promise.resolve();
 const saveProgress=()=>pendingSave=pendingSave.then(save);
 async function worker(workerIndex:number,onCrash:(error:Error)=>void){
  const sinks=new Set<ReturnType<typeof openVideoSink>>();
  let onChunkBatch:((buf:Buffer,frames:number,part:number)=>Promise<void>)|null=null;
  const validating=new Set<Promise<void>>();
  let muxFailure:Error|undefined;
  const chunkSecret='/batch';
  const checkpointRoute=chunkSecret+'/checkpoint';
  let sendingCheckpoint:Buffer|null=null,receivedCheckpoint:Buffer|null=null,receivingCheckpoint=false;
  const service=options.openLane?.();
  const origin=new URL(renderUrl).origin;
  const stream=await openTransfer(async(req,res)=>{
   if((req.headers.origin!==origin&&!(req.method==='GET'&&!req.headers.origin))||!req.url?.startsWith(chunkSecret)){
    res.writeHead(403);res.end();return;
   }
   res.setHeader('Access-Control-Allow-Origin',origin);
   res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
   res.setHeader('Access-Control-Allow-Headers','Content-Type');
   if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
   if(req.url===checkpointRoute){
    if(req.method==='GET'&&sendingCheckpoint){
     res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':sendingCheckpoint.length});
     res.end(sendingCheckpoint);
    }else if(req.method==='POST'&&receivingCheckpoint){
     try{
      const parts:Buffer[]=[];let size=0;
      for await(const part of req){
       size+=part.length;
       if(size>256*1024*1024)throw Error('Export checkpoint exceeds size limit');
       parts.push(part);
      }
      receivedCheckpoint=Buffer.concat(parts,size);
      res.writeHead(204);res.end();
     }catch{res.writeHead(400);res.end();}
    }else{res.writeHead(404);res.end();}
    return;
   }
   if(req.method!=='POST'){res.writeHead(404);res.end();return;}
   const u=new URL(req.url,'http://127.0.0.1');
   if(service?.dispatch(u.pathname.slice(chunkSecret.length),req,res))return;
   if(u.pathname!==chunkSecret){res.writeHead(404);res.end();return;}
   const handler=onChunkBatch;
   if(!handler||signal.aborted){res.writeHead(499);res.end();return;}
   const frames=Number(u.searchParams.get('frames')??0);
   try{
    const chunks:Buffer[]=[];
    let size=0;
    for await(const chunk of req){
     size+=chunk.length;
     if(size>Math.max(64*1024*1024,width*height*4))throw Error('Video batch exceeds size limit');
     chunks.push(chunk);
    }
    await handler(Buffer.concat(chunks,size),frames,Number(u.searchParams.get('part')??-1));
    res.writeHead(204);res.end();
   }catch(error){
    if(!res.headersSent){res.writeHead(500);res.end(String(error));}
   }
  });
  const chunkUrl=stream.url+chunkSecret;
  const abort=()=>stream.close();
  signal.addEventListener('abort',abort,{once:true});
  try{
   check(signal);
   if(attemptFailed)return;
   // Register the launch first so cancellation also closes a browser still starting up.
   const launch=launchRenderBrowser([...browserArgs,'--js-flags=--max-old-space-size='+memory.heapMiB]);
   laneBrowsers.push(launch);
   const browser=await launch;
   const disconnected=()=>onCrash(Error('Render browser '+(workerIndex+1)+' crashed'));
   browser.once('disconnected',disconnected);
   const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});

   let pageError='';
   page.on('pageerror',e=>{
    pageError=e.message;
    if(/out of memory|allocation failed/i.test(pageError))onCrash(e);
   });
   page.on('crash',()=>{
    pageError='Render page '+(workerIndex+1)+' crashed';
    // A crashed renderer may never return from its current page.evaluate().
    onCrash(Error(pageError));
   });
   page.on('console',msg=>{
    const text=msg.text();
    if(msg.type()==='error'&&service?.isError(text))onCrash(Error(text));
    else if(/GL_OUT_OF_MEMORY|CONTEXT_LOST_WEBGL|GL_CONTEXT_LOST_KHR/i.test(text))onCrash(Error('GPU 上下文丢失: '+text));
   });
   const params=new URLSearchParams({render:'1',batch:'1',mode:modeId});
   service?.configure(params,chunkUrl);
   await loadRenderPage(page,{origin:renderUrl,path:'/?'+params,appearance});
   const frame:FrameConfig={width,height,introHud:includeIntro,...baseView};
   if(workerIndex===0&&!doneFrames)progress(0,'正在加载地图和剧本');
   await page.evaluate(async({modeId,payloadUrl,frame})=>{
    let payload:unknown=null;
    if(payloadUrl){
     const response=await fetch(payloadUrl);
     if(!response.ok)throw Error('无法读取导出项目: '+response.status);
     payload=await response.json();
    }
    await (window as unknown as {nomosRender:VideoRenderAPI}).nomosRender.loadVideoProject({modeId,schemaVersion:1,payload},frame);
   },{modeId,payloadUrl,frame});
   const wcCodec=width*height>2073600?'avc1.640033':'avc1.640028';
   if(workerIndex===0&&!doneFrames)progress(0,start>0?'正在预演至源剧本第 '+start+' 秒并准备首帧':'正在准备首帧');
   const wcBitrate=Math.max(10_000_000,Math.round(width*height*fps*0.14));
   const useWebCodecs=!fallbackAfterInitFailure&&await page.evaluate(async({w,h,fps,codec,bitrate})=>{
    if(typeof VideoEncoder==='undefined')return false;
    try{
     const r=await VideoEncoder.isConfigSupported({
      codec,width:w,height:h,bitrate,framerate:fps,
      bitrateMode:'variable',latencyMode:'quality',
      hardwareAcceleration:'prefer-hardware',avc:{format:'annexb'}
     });
     return !!r?.supported;
    }catch{return false;}
   },{w:width,h:height,fps,codec:wcCodec,bitrate:wcBitrate});
   const introDuration=includeIntro?(await page.evaluate(()=>((window as unknown as {nomosRender:VideoRenderAPI}).nomosRender.introDuration)||0)):0;
   const introFrames=includeIntro&&introDuration>0?Math.round(introDuration*fps):0;
   const outroDuration=includeOutro?(await page.evaluate(()=>((window as unknown as {nomosRender:VideoRenderAPI}).nomosRender.outroDuration)||0)):0;
   const outroFrames=includeOutro&&outroDuration>0?Math.round(outroDuration*fps):0;
   total=introFrames+simTotal+outroFrames;
   if(options.soundtrack&&!soundtrack){
    soundtrack=options.soundtrack(audioPartial,{
     totalVideoDuration:total/fps,startOffset:start,introDuration:includeIntro?introFrames/fps:0
    },AbortSignal.any([signal,audioController.signal]));
    // The render and audio jobs run concurrently. Propagate audio errors at mux time.
    void soundtrack.catch(()=>{});
   }
   const segList:{name:string;count:number;isIntro:boolean;isOutro?:boolean;begin:number}[]=[];
   if(introFrames>0){
    segList.push({name:'clip-intro.mp4',count:introFrames,isIntro:true,begin:0});
   }
   for(let segment=0;segment<indices.length-1;segment++){
    const begin=indices[segment],finish=indices[segment+1];
    segList.push({name:'clip-'+String(segment).padStart(3,'0')+'.mp4',count:finish-begin,isIntro:false,begin});
   }
   let cursor=0;
   if(outroFrames>0){
    segList.push({name:'clip-outro.mp4',count:outroFrames,isIntro:false,isOutro:true,begin:simTotal});
   }
   let introGazeReady=false;
   const solarView=frame.globeLighting==='solar'&&frame.projection!=='flat';
   const fallbackEncArgs=useWebCodecs?null:resolveFallbackEncoderArgs();
   const cuts=exportLaneCuts(segList,activeWorkers,timingReport);
   const first=cuts[workerIndex],last=cuts[workerIndex+1];
   async function warmIntro(){
    if(solarView&&introFrames&&!introGazeReady){
     await page.evaluate(async({introFrames,fps,frame})=>{
      const api=(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender;
      for(let i=0;i<introFrames;i++)await api.renderIntroAt!(i/fps,frame,true);
     },{introFrames,fps,frame});
    }
    introGazeReady=true;
   }
   async function warmTo(at:number){
    if(at<=cursor)return;
    for(const candidate of [...savedCheckpoints].sort((a,b)=>b-a)){
     if(candidate>cursor&&candidate<=at&&await restoreCheckpoint(candidate,await readCheckpoint(candidate)))break;
    }
    if(at<=cursor)return;
    const started=performance.now();
    await page.evaluate(async args=>{const api=(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender;await api.advanceFrames!(args.start,args.cursor,args.at,args.fps,args.frame);},{start,cursor,at,fps,frame});
    timing.prefixMs+=Math.round(performance.now()-started);
    cursor=at;
   }
   async function restoreCheckpoint(at:number,saved:Buffer|null){
    if(!saved)return false;
    sendingCheckpoint=saved;
    try{
     await page.evaluate(checkpointUrl=>(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender.restoreExportCheckpoint!(checkpointUrl),chunkUrl+'/checkpoint');
     cursor=at;introGazeReady=true;timing.checkpointsRestored++;
     return true;
    }catch{check(signal);return false;}
    finally{sendingCheckpoint=null;}
   }
   async function captureCheckpoint(){
    receivingCheckpoint=true;
    try{
     await page.evaluate(checkpointUrl=>(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender.captureExportCheckpoint!(checkpointUrl),chunkUrl+'/checkpoint');
     return receivedCheckpoint;
    }catch{check(signal);return null;}
    finally{receivingCheckpoint=false;receivedCheckpoint=null;}
   }
   const needsReplay=options.needsReplay?.(frame)??false;
   if(needsReplay&&activeWorkers>1){
    // The last lane already needs the longest prefix. Reuse its checkpoints
    // for the other lanes instead of warming all of those prefixes again.
    const starts=cuts.slice(1,-1).map(cut=>segList[cut].begin).filter(at=>at>0);
    if(workerIndex===activeWorkers-1){
     for(const at of starts){
      check(signal);
      let saved=await readCheckpoint(at);
      if(!await restoreCheckpoint(at,saved)){
       await warmIntro();await warmTo(at);
       saved=await captureCheckpoint();
       if(saved){
        const file=checkpointFile(at);
        const frameNumber=Buffer.alloc(4);frameNumber.writeUInt32LE(at);
        await writeFile(file+'.tmp',Buffer.concat([checkpointIdentity,frameNumber,saved]));
        await renameWithRetry(file+'.tmp',file);
        savedCheckpoints.add(at);
        timing.checkpointsSaved++;
       }
      }
      checkpointGate(at).publish(Boolean(saved));
     }
    }else if(workerIndex>0&&segList[first].begin>0){
     if(attemptFailed)return;
     const at=segList[first].begin;
     const saved=await checkpointGate(at).ready;
     if(attemptFailed)return;
     if(saved)await restoreCheckpoint(at,await readCheckpoint(at));
    }
   }
   let lane:LaneHandle|undefined;
   const activeParts=new Map<number,{received:number;started:number;write:(data:Buffer)=>Promise<void>;finish:()=>Promise<void>}>();
   async function publishClip(file:string, name:string, count:number, started:number){
    const partial=file+'.partial.mp4';
    await validate(partial,count,false);
    await renameWithRetry(partial,file);
    record.clips.push({file:name,frames:count,sha:await hashFile(file,signal),elapsedMs:Math.round(performance.now()-started),worker:workerIndex});
    await saveProgress();
   }
   if(useWebCodecs)onChunkBatch=async(buf,frames,part)=>{
    check(signal);
    if(muxFailure)throw muxFailure;
    const sink=activeParts.get(part);
    if(!sink||!buf.length||!Number.isInteger(frames)||frames<=0||sink.received+frames>segList[part].count)throw Error('Unexpected encoded segment batch');
    await sink.write(buf);
    sink.received+=frames;
    doneFrames+=frames;progress(doneFrames/total,'GPU 编码 '+doneFrames+' / '+total);
    if(sink.received===segList[part].count){
     activeParts.delete(part);
     // Bound background multiplexing and verification on slow disks.
     if(validating.size>=2)await Promise.race(validating);
     const seg=segList[part];
     const task=sink.finish().then(()=>publishClip(join(work,seg.name),seg.name,seg.count,sink.started));
     validating.add(task);
     void task.then(()=>validating.delete(task),e=>{validating.delete(task);muxFailure=e;});
    }
   };
   const savedClips=new Map(record.clips.map(clip=>[clip.file,clip]));
   let lastMissing=last-1;
   while(lastMissing>=first&&savedClips.has(segList[lastMissing].name))lastMissing--;
   for(let sIdx=first;sIdx<last;sIdx++){
    // Each pending validation owns a muxer or ffprobe process. Apply backpressure
    // before starting another segment if storage is slower than the encoder.
    while(validating.size>=2)await Promise.race(validating);
    if(muxFailure)throw muxFailure;
    check(signal);const seg=segList[sIdx],file=join(work,seg.name),existing=savedClips.get(seg.name);
    if(activeWorkers>1&&availableMiB()<768)throw Error('可用内存低于 768 MiB，需要减少导出路数');
    if(existing){
     if(existing.frames!==seg.count||await hashFile(file,signal)!==existing.sha)throw Error('Saved segment changed; choose another output');
     doneFrames+=seg.count;progress(doneFrames/total,'Reusing '+seg.name);
     if(sIdx>lastMissing)continue;
     // A later missing clip needs the poses fixed by the first on-screen appearance of each label.
    }
    const started=performance.now(),begin=seg.begin;
    if(!seg.isIntro){
     // A later worker or resumed clip needs the iris history of the skipped intro.
     await warmIntro();
    }
    introGazeReady=true;
    if(!seg.isIntro&&begin>cursor){
     if(needsReplay){
      await warmTo(begin);
     }else if(solarView&&cursor===0){
      // A fixed shot needs only its first sample; the gaze clock integrates the time gap.
      await page.evaluate(async({start,frame})=>(window as unknown as {nomosRender:VideoRenderAPI}).nomosRender.renderAt(start,frame),{start,frame});
     }
    }
    if(!seg.isIntro&&!seg.isOutro)cursor=begin+seg.count;
    const partial=file+'.partial.mp4';
    if(useWebCodecs){
     lane??=await page.evaluateHandle(createLaneEncoder,{frame,fps,start,endTime,codec:wcCodec,bitrate:wcBitrate,chunkUrl});
     if(existing){
      await lane.evaluate((encoder,segment)=>encoder.render(segment),{...seg,part:null});
      if(pageError)throw Error(pageError);
      continue;
     }
     const sink=openVideoSink({width,height,fps,input:'annexb',output:partial,segment:true},signal);
     sinks.add(sink);
     activeParts.set(sIdx,{received:0,started,write:sink.write,
      finish:async()=>{await sink.finish();sinks.delete(sink);}
     });
     timing.segments![seg.name]=await lane.evaluate((encoder,segment)=>encoder.render(segment),{...seg,part:sIdx});
     if(pageError)throw Error(pageError);
     continue;
    }else{
     if(existing){
      await page.evaluate(renderRawFrames,{seg,frame,start,endTime,fps});
      if(pageError)throw Error(pageError);
      continue;
     }
     const sink=openVideoSink({width,height,fps,input:'rgba',output:partial,encoder:fallbackEncArgs!,segment:true},signal);
     sinks.add(sink);
     onChunkBatch=async buf=>{
      await sink.write(buf);
      progress(++doneFrames/total,'FFmpeg '+fallbackEncArgs![0]+' '+doneFrames+' / '+total);
     };
     await page.evaluate(renderRawFrames,{seg,frame,start,endTime,fps,chunkUrl});
     onChunkBatch=null;
     if(pageError)throw Error(pageError);
     await sink.finish();
     sinks.delete(sink);
    }
    await publishClip(file,seg.name,seg.count,started);
   }
   if(lane){
    await lane.evaluate(encoder=>encoder.finish());
    await Promise.all(validating);
    if(muxFailure)throw muxFailure;
    if(activeParts.size)throw Error('Incomplete encoded segments');
    await lane.dispose();
   }
   const diagnostic=await service?.finish?.(page);
   if(diagnostic){
    const reports=record as unknown as Record<string,{pages:Record<string,unknown>[]}>;
    const key=diagnostic.key;
    (reports[key]??={...diagnostic.metadata,pages:[]}).pages.push(diagnostic.page);
   }
   browser.off('disconnected',disconnected);
   if(workerIndex===0&&afterVideo){
    coverPage=page;
    // The cover reloads the project in the warm renderer. Keep its private
    // simulation channel available until the page is done with the scene.
    releaseCoverLane=()=>{stream.close();service?.close();};
   }
   else await browser.close();
  }finally{
   signal.removeEventListener('abort',abort);
   onChunkBatch=null;
   if(workerIndex!==0||!releaseCoverLane){stream.close();service?.close();}
   await Promise.allSettled([...sinks].map(s=>s.close()));
   await Promise.allSettled(validating);
  }
 }
  let attemptFailed=false;
  let retriedSingleLane=false;
  let fallbackAfterInitFailure=false;
  try{
  for(;;){
    attemptFailed=false;checkpointGates.clear();timing.workers=activeWorkers;
    (timing.memoryAttempts??=[]).push(memory);
    await saveProgress();
    progress(0,'正在启动 '+activeWorkers+' 路渲染，每路 JS 老生代堆上限 '+memory.heapMiB+' MiB');
   let reportCrash!:(error:Error)=>void;
   const crashed=new Promise<never>((_,reject)=>{reportCrash=reject;});
   const jobs=Array.from({length:activeWorkers},(_,i)=>worker(i,reportCrash));
   try{await Promise.race([Promise.all(jobs),crashed]);break;}
   catch(error){
     attemptFailed=true;
     if(!signal.aborted)progress(total?doneFrames/total:0,'渲染中断：'+String(error));
     for(const gate of checkpointGates.values())gate.publish(false);
    await closeLaneBrowsers();await Promise.allSettled(jobs);check(signal);
    laneBrowsers.length=0;
    closeCoverLane();
    coverPage=undefined;
    // Some drivers advertise a supported format but reject it on the first
    // encode. Before the first validated clip we can safely switch encoders.
    if(activeWorkers===1&&!fallbackAfterInitFailure&&!record.clips.length&&/encoder initialization error|closed codec/i.test(String(error))){
     fallbackAfterInitFailure=true;
     memory=planExportMemory(1,width*height,start+duration);
     doneFrames=0;
     progress(0,'硬件编码器初始化失败，改用 FFmpeg');
     continue;
    }
    if(retriedSingleLane)throw error;
    const next=retryExportMemory(memory,error,width*height,start+duration);
    if(!next)throw error;
    retriedSingleLane=activeWorkers===1;
    memory=next;
    activeWorkers=memory.workers;doneFrames=0;
    progress(0,'重试：使用 '+activeWorkers+' 路并行渲染');
   }
  }
  const clipOrder=(name:string)=>name==='clip-intro.mp4'?-1:name==='clip-outro.mp4'?1e9:Number(name.slice(5,-4));
  record.clips.sort((a,b)=>clipOrder(a.file)-clipOrder(b.file));
  if(coverPage&&prepareCover){
   const page=coverPage;
   // Start once all render lanes have finished so the cover only overlaps mux and decode.
   preparingCover=prepareCover(join(work,record.clips[0].file),folder,pendingCover,page).then(async(result)=>{
    await page.context().close().catch(()=>{});
    coverPage=undefined;
    return result;
   },()=>undefined);
  }
  await writeFile(listPath,record.clips.map(c=>"file '"+c.file+"'\nduration "+(c.frames/fps).toFixed(9)).join('\n')+'\n');
  const partial=join(work,'combined.partial.mp4');
  const mix=await soundtrack;
  record.music=mix??[];
  const audioInputs=hasMusic?['-i',audioPartial,'-map','0:v:0','-map','1:a:0','-shortest']:[];
  progress(0.99,'正在封装并校验成片');
  const muxStarted=performance.now();
  await run('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i',listPath,
   ...audioInputs,'-c','copy','-metadata','title='+title,'-movflags','+faststart',partial],signal);
  record.streams=await validate(partial,total,true,hasMusic);
  timing.finalMuxValidateMs=Math.round(performance.now()-muxStarted);
  timing.wallMs=Math.round(performance.now()-exportStarted);
  await renameWithRetry(partial,final);record.completedFrames=total;await save();
  let coverPath:string|undefined,coverPath4x3:string|undefined;
  const preparedCover=await preparingCover;
  if(preparedCover){
   check(signal);
   try{
    if(preparedCover.coverPath4x3){
     const target4x3=coverPathFor4x3(targetCover);
     await renameWithRetry(preparedCover.coverPath4x3,target4x3);
     coverPath4x3=target4x3;
    }
    await renameWithRetry(pendingCover,targetCover);
    coverPath=targetCover;
   }catch{check(signal);}
  }
  await cleanup();await afterVideo?.(final,coverPage,coverPath,coverPath4x3);
  progress(1,'Completed');return final;
 }finally{
  audioController.abort();
  signal.removeEventListener('abort',stopBrowser);
  await Promise.all([closeLaneBrowsers(),soundtrack?.catch(()=>{}),preparingCover]);
  closeCoverLane();
 }
}
