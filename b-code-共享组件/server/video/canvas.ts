import {mkdir,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {frameCount,streamCanvasFrames,type CanvasExport,type PageRunner} from './frames.js';
import {openVideoSink,validateVideo} from './encoder.js';

export interface MovieOptions extends CanvasExport {
 preferHardwareH264?:boolean;
 filename:string;
 outputDir:string;
 music?:{file:string;start:number};
 metadata?:{comment:string};
}

export async function exportCanvasVideo(options:MovieOptions,signal:AbortSignal,progress:(fraction:number)=>void,run:PageRunner){
 signal.throwIfAborted();
 const count=frameCount(options);
 const {outputDir,filename,fps}=options;
 await mkdir(outputDir,{recursive:true});
 const output=join(outputDir,filename),tmp=output+'.'+randomUUID()+'.part.mp4';
 let reported=0;
 async function encode(input:'rgba'|'annexb'){
  const sink=openVideoSink({...options,duration:count/fps,input,output:tmp},signal);
  try{
   let completed=0;
   await streamCanvasFrames(options,sink.signal,async frame=>{
    await sink.write(frame);
    if(++completed%Math.max(1,Math.floor(fps/4))===0&&completed<count&&completed>reported){
     reported=completed;progress(completed/count);
    }
   },run,input);
   await sink.finish();
   await validateVideo(options,signal,tmp,count,false,!!options.music);
  }finally{
   await sink.close();
  }
 }
 try{
  if(options.preferHardwareH264&&options.independentFrames){
   try{await encode('annexb');}
   catch(error){
    signal.throwIfAborted();
    if(!/NOMOS_AVC_UNAVAILABLE|Video validation failed|Video frame count mismatch|Bitstream filter not found/.test(String(error)))throw error;
    await encode('rgba');
   }
  }else await encode('rgba');
  signal.throwIfAborted();
  await rename(tmp,output);
  progress(1);
  return output;
 }finally{
  await rm(tmp,{force:true});
 }
}
