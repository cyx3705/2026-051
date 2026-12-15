import {drawMapPanel,font,ink,muted,line,panelMargins} from './map-panel.js';
import type {FrameConfig} from '../src/engine-types.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {DEG,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {renderPageUrl} from '../../../2026-052-NomosCore/b-code-宿主/contracts/render-appearance.js';

export type CameraStill={kind:'camera';date:string;lon:number;lat:number;heightKm:number;pitch:number;bearing:number};
export type Picture={kind:'image';src:string};
export type Inset={title:string;caption?:string;source:CameraStill|Picture};
export type PreparedInset=Inset&{image:HTMLImageElement|HTMLCanvasElement};
type StillFrame=FrameConfig&{bearing:number;photoDate:string};
type StillApi={renderAt(t:number,frame:StillFrame):Promise<HTMLCanvasElement>};
type StillWindow=Window&{nomosRender?:StillApi};
const aspect=1.5;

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
   if(s.kind==='image'){
    ready=decodePicture(s.src);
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

type InsetBounds={
 hud?:{x:number;width:number};
 dock?:Pick<DOMRect,'top'|'right'|'bottom'>;
 right?:number;
};
const cardWidth=432,pad=24,imageWidth=cardWidth-2*pad,imageHeight=imageWidth/aspect;

export function insetLayout(width:number,height:number,withTitle:boolean,withCaption:boolean,bounds:InsetBounds={}){
 const {side,vertical}=panelMargins(width);
 let top=withTitle?72:pad,foot=withCaption?60:pad;
 const {hud,dock,right=width}=bounds;
 let x=hud?.x??side,bottom=height-vertical;
 let scale=(hud?.width??cardWidth*width/1920)/cardWidth;
 // In the editor, stack above the left dock when possible. Short
 // viewports leave room beside it, aligned with its lower edge.
 if(dock&&dock.right>x&&dock.top<bottom){
  const gap=12,room=dock.top-2*gap-vertical-64*width/1920;
  if((top+imageHeight+foot)*scale>room){
   const header=withTitle?64:pad,footer=withCaption?48:pad;
   if((header+imageHeight+footer)*scale<=room){top=header;foot=footer;}
   else{x=dock.right+gap;bottom=dock.bottom;}
  }
  if(x<dock.right)bottom=dock.top-gap;
 }
 const cardHeight=top+imageHeight+foot;
 scale=Math.min(scale,(right-x-side)/cardWidth,(bottom-vertical)/cardHeight);
 return {x,y:bottom-cardHeight*scale,scale,top,foot,cardHeight};
}

export function drawInset(ctx:CanvasRenderingContext2D,item:PreparedInset,width:number,height:number,bounds?:InsetBounds){
 const {image,title,caption,source}=item;
 const {x,y,scale,top,foot,cardHeight}=insetLayout(width,height,!!title,!!caption,bounds);
 if(scale<=0)return;
 ctx.save();
 ctx.translate(x,y);ctx.scale(scale,scale);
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
 ctx.restore();
}
