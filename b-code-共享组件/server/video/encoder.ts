import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';

export interface VideoSize {width:number;height:number;fps:number}
interface EncoderOptions extends VideoSize {
 input:'rgba'|'annexb';
 output:string;
 // Omit for the quality-preserving software profile.
 encoder?:string[];
 segment?:boolean;
 duration?:number;
 music?:{file:string;start:number};
 metadata?:{comment:string};
}

export function encoderArgs(o:EncoderOptions){
 const {width,height,fps,music,metadata}=o;
 return ['-hide_banner','-loglevel','error','-y',
  ...(o.input==='annexb'
    ?['-fflags','+genpts','-r',String(fps),'-f','h264','-framerate',String(fps)]
    :['-f','rawvideo','-pixel_format','rgba','-video_size',width+'x'+height,'-r',String(fps)]),
  '-i','-',
  ...(music?['-stream_loop','-1','-ss',String(music.start),'-i',music.file,'-map','0:v','-map','1:a','-t',String(o.duration),
    '-af','afade=t=in:d=1.5,afade=t=out:st='+Math.max(0,o.duration!-2)+':d=2','-c:a','aac','-b:a','192k']:['-an']),
  '-c:v',...(o.input==='annexb'?['copy']:[...(o.encoder??['libx264','-crf','18']),'-pix_fmt','yuv420p']),
  // Raw Annex B carries no container timestamps. The offline encoder clock
  // may differ from playback. Set the final packet duration as well as PTS.
  ...(o.input==='annexb'&&!o.segment?['-bsf:v','h264_metadata=tick_rate='+2*fps+'/1:level=auto,setts=pts=N:dts=N:duration=1']:[]),
  ...(o.segment?['-video_track_timescale',String(fps*1000)]:[]),'-movflags','+faststart',
  ...(metadata?['-metadata','comment='+metadata.comment]:[]),o.output];
}

// All paths share the same encoder lifecycle. A write completes only when its
// buffer can be released. In particular, EPIPE must never leave a drain pending.
export function openVideoSink(options:EncoderOptions,signal:AbortSignal){
 signal.throwIfAborted();
 const child=spawn('ffmpeg',encoderArgs(options),{windowsHide:true,stdio:['pipe','ignore','pipe']});
 const failed=new AbortController();
 let details='',ending=false;
 const failure=()=>Error(details.trim()||'视频编码失败');
 child.stderr.on('data',b=>{details=(details+b).slice(-10000);});
 child.stdin.on('error',e=>failed.abort(e));
 child.once('error',e=>failed.abort(e));
 const stop=()=>{if(!ending)ending=true;child.kill();};
 signal.addEventListener('abort',stop,{once:true});
 const closed=new Promise<void>(resolve=>child.once('close',code=>{
  signal.removeEventListener('abort',stop);
  if(!ending||code!==0)failed.abort(failure());
  resolve();
 }));
 const active=AbortSignal.any([signal,failed.signal]);
 return {
  signal:active,
  async write(data:Buffer){
   active.throwIfAborted();
   if(ending)throw Error('视频流已结束');
   if(options.input==='rgba'&&data.length!==options.width*options.height*4)throw Error('Incomplete RGBA frame');
   await new Promise<void>((resolve,reject)=>child.stdin.write(data,e=>e?reject(e):resolve()));
  },
  async finish(){
   active.throwIfAborted();
   ending=true;child.stdin.end();
   await closed;
   active.throwIfAborted();
  },
  async close(){stop();await closed;},
 };
}

export async function run(cmd:string,args:string[],signal:AbortSignal){
 const p=spawn(cmd,args,{windowsHide:true,signal,stdio:['ignore','pipe','pipe']});
 let out='',err='';
 p.stdout.on('data',b=>out+=b);
 p.stderr.on('data',b=>err=(err+b).slice(-10000));
 const [code]=await once(p,'close');
 if(code!==0)throw Error(err||cmd+' failed');
 return out;
}

let cachedFallbackEncoderArgs:string[]|null=null;
export function resolveFallbackEncoderArgs():string[]{
 if(cachedFallbackEncoderArgs)return cachedFallbackEncoderArgs;
 const candidates:string[][]=[
  ['h264_nvenc','-preset','p4','-cq','20'],
  ['h264_qsv','-preset','veryfast','-global_quality','20'],
  ['h264_amf','-quality','speed'],
  ['libx264','-threads','0','-preset','veryfast','-crf','20']
 ];
 for(const args of candidates){
  const probe=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=black:s=256x256:d=0.1:r=30','-c:v',...args,'-pix_fmt','yuv420p','-f','null','-'],{windowsHide:true});
  if(probe.status===0){cachedFallbackEncoderArgs=args;return args;}
 }
 cachedFallbackEncoderArgs=['libx264','-threads','0','-preset','veryfast','-crf','20'];
 return cachedFallbackEncoderArgs;
}

export async function validateVideo({width,height,fps}:VideoSize,signal:AbortSignal,file:string,frames:number,decode:boolean,requireAudio=false){
  const data=JSON.parse(await run('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames','-of','json',file],signal));
  const v=data.streams.find((s:{codec_type:string})=>s.codec_type==='video'), [num,den]=String(v?.avg_frame_rate).split('/').map(Number);
  if(v?.codec_name!=='h264'||v.width!==width||v.height!==height||!den||Math.abs(num/den-fps)>0.05)throw Error('Video validation failed: '+file);
  const audio=data.streams.find((s:{codec_type:string})=>s.codec_type==='audio');
  if(requireAudio&&audio?.codec_name!=='aac')throw Error('Audio validation failed (expected aac): '+file);
  let count=Number(v.nb_frames);
  if(decode){
   // Keep decoded surfaces in video memory. Count output frames after the decoder has drained.
   const decoded=(options:string[])=>run('ffmpeg',['-nostdin','-v','error','-xerror','-nostats',...options,'-i',file,
    '-map','0:v:0','-fps_mode','passthrough','-c:v','wrapped_avframe','-f','null','-','-progress','pipe:1'],signal);
   let progress:string;
   try{progress=await decoded(['-hwaccel','cuda','-hwaccel_output_format','cuda']);}
   catch{signal.throwIfAborted();progress=await decoded([]);}
   const counts=[...progress.matchAll(/^frame=(\d+)\s*$/gm)];
   if(!/^progress=end\s*$/m.test(progress))throw Error('Incomplete video decode: '+file);
   count=Number(counts.at(-1)?.[1]);
  }
  if(count!==frames)throw Error('Video frame count mismatch: '+file);
  return {videoCodec:String(v.codec_name),audioCodec:audio?String(audio.codec_name):null};
 }
