import {paintMask,type MaskGeometry} from './photo-mask.js';
import type {GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

let geometry:MaskGeometry,ctx:OffscreenCanvasRenderingContext2D;
self.onmessage=({data}:{data:{geometry?:MaskGeometry;frame?:GlobeFrame}})=>{
 if(data.geometry){geometry=data.geometry;return;}
 try{
  const frame=data.frame;
  // Keep the many small path operations off the WebGL command queue.
  ctx??=new OffscreenCanvas(frame.width,frame.height).getContext('2d',{willReadFrequently:true});
  if(ctx.isContextLost())throw Error('mask context lost');
  paintMask(ctx,geometry,frame);
  const image=ctx.canvas.transferToImageBitmap();
  self.postMessage(image,{transfer:[image]});
 }catch{self.postMessage(null);}
};
