import {drawMapPanel,font,ink,muted,line} from './map-panel.js';
import {insetLayout,aspect,cardWidth,pad,imageWidth,imageHeight,type InsetBounds} from '../contracts/history-panel.js';
export {insetLayout};
import type {FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {DEG,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {renderPageUrl} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';

export type CameraStill={kind:'camera';date:string;lon:number;lat:number;heightKm:number;pitch:number;bearing:number};
export type Picture={kind:'image';src:string};
export type ArchiveStill={kind:'archive';sha256:string};
export type Inset={title:string;caption?:string;source:CameraStill|Picture|ArchiveStill;opacity?:number};
export type PreparedInset=Inset&{image:HTMLImageElement|HTMLCanvasElement};
type StillFrame=FrameConfig&{bearing:number;photoDate:string};
type StillApi={renderAt(t:number,frame:StillFrame):Promise<HTMLCanvasElement>};
type StillWindow=Window&{nomosRender?:StillApi};

export function stillFrame(s:CameraStill,height:number):StillFrame{
 const center=lonLatToMercator(s.lon*DEG,s.lat*DEG);
 return {width:Math.round(height*aspect),height,projection:'globe',photoDate:s.date,
  camera:{...center,scale:s.heightKm*1000/(height*Math.cos(s.lat*DEG))},
  globePitch:s.pitch,bearing:s.bearing*DEG,globeLighting:'studio',
  layers:{height:true,landscape:true,water:true,regionFill:true,borders:true,cities:true,events:false}};
}

// A render-only mode in a separate document. Never seek, resize or rotate
// the editor's map, and never mount any film captions or nested insets here.
export function stillCamera(map:NomosMap,signal:AbortSignal):StillApi{
 return {async renderAt(_,frame){
  await map.seekHistoryDate(frame.photoDate,signal);
  signal.throwIfAborted();
  map.renderer.globe.bearing=frame.bearing;
  return map.renderFrame(frame);
 }};
}

async function openCamera(url:string,signal:AbortSignal){
 const child=document.createElement('iframe');
 child.setAttribute('aria-hidden','true');
 child.style.cssText='position:fixed;left:-4000px;top:0;visibility:hidden;pointer-events:none;border:0';
 child.width='900';child.height='600';child.src=url;
 document.body.append(child);
 const remove=()=>child.remove();
 signal.addEventListener('abort',remove,{once:true});
 const until=AbortSignal.timeout(120000);
 while(!(child.contentWindow as StillWindow)?.nomosRender){
  signal.throwIfAborted();
  if(until.aborted){remove();throw Error('局部地图相机启动超时');}
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 return (child.contentWindow as StillWindow).nomosRender!;
}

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

// Copy each finished exposure before the next call reuses the render surface.
export function createInsetLibrary(signal:AbortSignal){
 let camera:Promise<StillApi>|undefined,url='';
 let queue=Promise.resolve();
 const cache=new Map<string,Promise<HTMLCanvasElement|HTMLImageElement>>();
 let lifetime:AbortController|undefined;
 const clear=()=>{
  lifetime?.abort();lifetime=undefined;camera=undefined;
  queue=Promise.resolve();cache.clear();
 };
 signal.addEventListener('abort',clear,{once:true});
 function prepare(inset:Inset,height:number,view:FrameConfig|ReturnType<NomosMap['getView']>):Promise<PreparedInset>{
  signal.throwIfAborted();
  const s=inset.source;
  const size=Math.max(480,Math.min(1440,Math.round(height/1080*400)));
  const path=renderPageUrl(location.origin,'/?render=1&mode=historical-map&still=1',view);
  if(url!==path){clear();url=path;}
  const key=s.kind==='image'?s.src:JSON.stringify([size,s]);
  let ready=cache.get(key);
  if(!ready){
   if(s.kind!=='camera'){
    ready=s.kind==='archive'?decodeArchive(s.sha256):decodePicture(s.src);
    void ready.catch(()=>{if(cache.get(key)===ready)cache.delete(key);});
   }
   else{
    const local=(lifetime??=new AbortController()).signal;
    const capture=async()=>{
     local.throwIfAborted();signal.throwIfAborted();
     const api=await (camera??=openCamera(path,local));
     const frame=stillFrame(s,size);
     const canvas=await api.renderAt(0,frame);
     local.throwIfAborted();
     if(canvas.width!==frame.width||canvas.height!==frame.height)throw Error('局部地图尺寸不匹配');
     const image=document.createElement('canvas');
     image.width=canvas.width;image.height=canvas.height;
     image.getContext('2d')!.drawImage(canvas,0,0);
     return image;
    };
    ready=queue.then(capture);
    queue=ready.then(()=>{},()=>{if(!local.aborted)clear();});
   }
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
  ctx.fillText(title,30,top/2+5,source.kind==='camera'?177:cardWidth-60);
  if(source.kind==='camera'){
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
