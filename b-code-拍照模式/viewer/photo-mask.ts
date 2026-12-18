import {appendGlobeFill,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export type MaskGeometry={
 base:Float64Array[];
 edits:{include:boolean;polygons:Float64Array[][]}[];
};

export function paintMask(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,
 geometry:MaskGeometry,frame:GlobeFrame){
 const paths=new Map<Float64Array[],Path2D>();
 const fill=(polygon:Float64Array[])=>{
  let path=paths.get(polygon);
  if(!path){
   path=new Path2D();
   for(const ring of polygon)appendGlobeFill(path,ring,frame);
   paths.set(polygon,path);
  }
  ctx.fill(path,'evenodd');
 };
 ctx.globalCompositeOperation='source-over';
 ctx.clearRect(0,0,frame.width,frame.height);
 fill(geometry.base);
 for(const {include,polygons} of geometry.edits){
  ctx.globalCompositeOperation=include?'source-over':'destination-out';
  for(const polygon of polygons)fill(polygon);
 }
}

// One immutable set of doubles per film. Send only the camera each frame.
// A missing worker or lost surface falls back to the identical local paths.
export function maskRenderer(geometry:MaskGeometry,signal:AbortSignal){
 let worker:Worker|undefined,disabled=false;
 let pending:((image?:ImageBitmap)=>void)|undefined;
 function stop(){
  disabled=true;
  worker?.terminate();worker=undefined;
  pending?.();pending=undefined;
 }
 signal.addEventListener('abort',stop,{once:true});
 return (frame:GlobeFrame)=>{
  if(disabled||signal.aborted||pending||typeof Worker==='undefined')return;
  try{
   if(!worker){
    worker=new Worker(new URL('./photo-mask-worker.js',import.meta.url),{type:'module'});
    worker.onerror=worker.onmessageerror=stop;
    worker.onmessage=({data})=>{
     if(!data){stop();return;}
     if(pending)pending(data);else data.close();
     pending=undefined;
    };
    worker.postMessage({geometry});
   }
   const task=new Promise<ImageBitmap|undefined>(resolve=>pending=resolve);
   worker.postMessage({frame});
   return task;
  }catch{stop();return;}
 };
}
