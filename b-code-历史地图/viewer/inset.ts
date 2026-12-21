import {drawMapPanel,font,ink,muted,line} from './map-panel.js';
import {insetLayout,cardWidth,pad,imageWidth,imageHeight,type InsetBounds} from '../contracts/history-panel.js';
export {insetLayout};
import {validTopicId,validPhotoId} from '../contracts/project.js';

export type MapPhoto={kind:'photo';topicId:string;event:string;date:string};
export type Picture={kind:'image';src:string};
export type ArchiveStill={kind:'archive';sha256:string};
export type Inset={title:string;caption?:string;source:MapPhoto|Picture|ArchiveStill;opacity?:number};
export type PreparedInset=Inset&{image:HTMLImageElement|HTMLCanvasElement};
// Keep a bounded, self-contained raster. Export requires no local paths or network.
export async function readPicture(src:File){
 if(!['image/png','image/jpeg','image/webp'].includes(src.type))throw Error('请选择 PNG、JPEG 或 WebP 图片');
 const image=await createImageBitmap(src);
 const canvas=document.createElement('canvas');
 try{
  const ratio=Math.min(1,1800/image.width,1200/image.height);
  canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
  canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
 }finally{image.close();}
 return canvas.toDataURL('image/webp',.94);
}

export async function decodePicture(src:string){
 if(!/^data:image\/(png|jpeg|webp);base64,/.test(src))throw Error('请选择 PNG、JPEG 或 WebP 图片');
 const img=new Image();
 img.src=src;
 await img.decode();
 return img;
}

// Only a digest may enter the same-origin image path. The catalogue link
// belongs to the editor and is never fetched while rendering.
export async function decodeArchive(sha256:string){
 if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('无效的史料图编号');
 const image=new Image();
 image.src='/api/map/events/illustrations/'+sha256+'.jpg';
 try{await image.decode();}catch{throw Error('无法读取本地事件场史料图 '+sha256.slice(0,12));}
 return image;
}

async function decodePhoto(photo:MapPhoto){
 if(!validTopicId(photo.topicId)||!validPhotoId(photo.event))throw Error('无效的局部图片编号');
 const image=new Image();
 image.src='/modes/historical-map/api/insets/'+photo.topicId+'/'+photo.event+'.webp';
 try{await image.decode();}catch{throw Error('无法读取视频目录局部图 '+photo.event+'.webp');}
 return image;
}

export function createInsetLibrary(signal:AbortSignal){
 const cache=new Map<string,Promise<HTMLImageElement>>();
 const clear=()=>cache.clear();
 signal.addEventListener('abort',clear,{once:true});
 function prepare(inset:Inset):Promise<PreparedInset>{
  signal.throwIfAborted();
  const s=inset.source;
  const key=s.kind==='image'?s.src:JSON.stringify(s);
  let ready=cache.get(key);
  if(!ready){
   ready=s.kind==='archive'?decodeArchive(s.sha256):s.kind==='photo'?decodePhoto(s):decodePicture(s.src);
   void ready.catch(()=>{if(cache.get(key)===ready)cache.delete(key);});
   cache.set(key,ready);
   if(cache.size>6)cache.delete(cache.keys().next().value!);
  }
  return ready.then(image=>({...inset,image}));
 }
 return {prepare,clear};
}

// Fade the complete card as one layer. Drawing paper, image and ink with
// separate partial opacities would let the map bleed through unevenly.
let scratch:HTMLCanvasElement|undefined;
export function drawInset(ctx:CanvasRenderingContext2D,item:PreparedInset,width:number,height:number,bounds?:InsetBounds){
 const {title,caption,opacity=1}=item;
 const {x,y,scale,top,foot,cardHeight}=insetLayout(width,height,!!title,!!caption,bounds);
 if(scale<=0||opacity<=0)return;
 ctx.save();
 if(opacity<1){
  const left=Math.floor(x)-48,upper=Math.floor(y)-48;
  const w=Math.ceil(cardWidth*scale)+98,h=Math.ceil(cardHeight*scale)+98;
  const canvas=scratch??=document.createElement('canvas');
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const layer=canvas.getContext('2d')!;
  layer.clearRect(0,0,w,h);
  layer.save();layer.translate(x-left,y-upper);layer.scale(scale,scale);
  paintCard(layer,item,top,foot,cardHeight);
  layer.restore();
  ctx.globalAlpha*=opacity;
  ctx.drawImage(canvas,left,upper);
 }else{
  ctx.translate(x,y);ctx.scale(scale,scale);
  paintCard(ctx,item,top,foot,cardHeight);
 }
 ctx.restore();
}

function paintCard(ctx:CanvasRenderingContext2D,item:PreparedInset,top:number,foot:number,cardHeight:number){
 const {image,title,caption,source}=item;
 drawMapPanel(ctx,cardWidth,cardHeight);
 ctx.textAlign='left';ctx.textBaseline='middle';
 if(title){
  ctx.font=font(27,700);ctx.fillStyle=ink;
  ctx.fillText(title,30,top/2+5,source.kind==='photo'?177:cardWidth-60);
  if(source.kind==='photo'){
   ctx.textAlign='right';ctx.fillStyle=muted;ctx.font=font(21);
   ctx.fillText('事件日  '+source.date,cardWidth-30,top/2+6,188);ctx.textAlign='left';
  }
 }
 const ratio=Math.min(imageWidth/image.width,imageHeight/image.height);
 const iw=image.width*ratio,ih=image.height*ratio;
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(image,(cardWidth-iw)/2,top+(imageHeight-ih)/2,iw,ih);
 ctx.lineWidth=1;ctx.strokeStyle=line;ctx.strokeRect(pad,top,imageWidth,imageHeight);
 if(caption){
  ctx.fillStyle='#403f37';ctx.font=font(22);
  ctx.fillText(caption,30,top+imageHeight+foot/2-3,cardWidth-60);
 }
}
