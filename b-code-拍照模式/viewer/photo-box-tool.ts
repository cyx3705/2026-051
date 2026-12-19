import type {NomosModeContext} from '../../b-code-共享组件/media/viewer/mode.js';
import type {mountCountryPhoto} from './country-photo.js';
import type {PhotoPolygons} from '../contracts/country-photo.js';
import type {PhotoBox} from './photo-box.js';

export function photoBoxTool({map,overlayRoot,signal}:NomosModeContext,photo:ReturnType<typeof mountCountryPhoto>){
 const canvas=document.querySelector<HTMLCanvasElement>('canvas#map')!;
 const box=document.createElement('div');
 box.className='photo-selection-box';
 box.hidden=true;
 overlayRoot.append(box);
 const {globe,camera,state,gpu}=map.renderer;
 let drag:{id:number;x:number;y:number}|undefined;
 let worker:Worker|undefined,serial=0;
 let pending:{id:number;resolve:(islands:PhotoPolygons)=>void;reject:(error:Error)=>void}|undefined;
 const enabled=()=>photo.mergeLevel==='islands'||photo.mergeLevel==='regions';
 function prepare(){
  if(worker)return worker;
  const source=worker=new Worker(new URL('./photo-island-worker.js',import.meta.url),{type:'module'});
  source.onmessage=({data})=>{
   if(!pending||data.id!==pending.id)return;
   if(data.error)pending.reject(Error(data.error));
   else pending.resolve(data.geometry);
   pending=undefined;
  };
  source.onerror=()=>{
   pending?.reject(Error('岛屿识别加载失败，请重试。'));
   pending=undefined;
   source.terminate();
   worker=undefined;
  };
  source.postMessage({id:0});
  return source;
 }
 function select(area:PhotoBox,abort:AbortSignal){
  return new Promise<PhotoPolygons>((resolve,reject)=>{
   const source=prepare(),id=++serial;
   pending={id,resolve,reject};
   abort.addEventListener('abort',()=>{
    if(pending?.id===id){pending=undefined;reject(abort.reason);}
   },{once:true});
   source.postMessage({id,box:area});
  });
 }
 function clear(){
  const id=drag?.id;
  drag=undefined;
  box.hidden=true;
  if(id!==undefined&&canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
 }
 function cancel(){
  if(!drag)return;
  clear();
  photo.cancelBox();
 }
 function rect(e:PointerEvent):PhotoBox['rect']{
  const {x,y}=drag!;
  return [Math.min(x,e.clientX),Math.min(y,e.clientY),Math.max(x,e.clientX),Math.max(y,e.clientY)];
 }
 const capture={capture:true,signal};
 canvas.addEventListener('pointerdown',e=>{
  if(!enabled()||e.button!==2||state.drag)return;
  if(photo.boxPending)photo.cancelBox();
  e.preventDefault();
  e.stopImmediatePropagation();
  globe.stopMotion();
  canvas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY};
 },capture);
 canvas.addEventListener('pointermove',e=>{
  if(e.pointerId!==drag?.id)return;
  e.stopImmediatePropagation();
  const [left,top,right,bottom]=rect(e);
  Object.assign(box.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
  box.hidden=false;
 },capture);
 canvas.addEventListener('pointerup',e=>{
  if(e.pointerId!==drag?.id)return;
  e.stopImmediatePropagation();
  const [l,t,r,b]=rect(e);
  clear();
  if(r-l<2||b-t<2)return;
  const {left,top,width,height}=canvas.getBoundingClientRect();
  const {width:w,height:h}=state;
  // Freeze the projection on release, before loading any geometry.
  const area:PhotoBox={rect:[Math.max(0,(l-left)*w/width),Math.max(0,(t-top)*h/height),
    Math.min(w,(r-left)*w/width),Math.min(h,(b-top)*h/height)],
   camera:{x:camera.x,y:camera.y,scale:camera.scale},width:w,height:h,
   frame:state.projection==='globe'&&gpu?globe.frame(w,h,state.globeLighting,state.sunLon):null};
  void photo.pickBox(area,abort=>select(area,abort));
 },capture);
 for(const event of ['pointercancel','lostpointercapture'] as const)
  canvas.addEventListener(event,e=>{if(e.pointerId===drag?.id)cancel();},capture);
 canvas.addEventListener('wheel',e=>{
  if(drag){e.preventDefault();e.stopImmediatePropagation();}
 },{...capture,passive:false});
 window.addEventListener('blur',cancel,{signal});
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(drag||photo.boxPending)){
   e.preventDefault();e.stopImmediatePropagation();clear();photo.cancelBox();
  }
 },capture);
 signal.addEventListener('abort',()=>{
  clear();
  worker?.terminate();
  box.remove();
  canvas.classList.remove('photo-box-tool');
 },{once:true});
 let active:typeof photo.mergeLevel;
 return ()=>{
  if(!photo.selected&&drag)clear();
  if(active===photo.mergeLevel)return;
  active=photo.mergeLevel;
  clear();
  canvas.classList.toggle('photo-box-tool',enabled());
  if(active==='islands')prepare();
 };
}
