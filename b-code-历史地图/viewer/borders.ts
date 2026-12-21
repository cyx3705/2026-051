import type {Bounds,Camera,MapState} from '../../b-code-共享组件/media/src/engine-types.js';
import {CountryFillGPU} from '../src/viewer-runtime.js';
import {historicalBoundaryAt,type HistoricalBoundaryPeriod,type HistoricalTimeline,type HistoricalTerritory} from '../contracts/project.js';

export function territoryBounds({rings}:HistoricalTerritory):Bounds{
 const bounds:Bounds=[Infinity,Infinity,-Infinity,-Infinity];
 for(const ring of rings)for(const [x,y] of ring){
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
 }
 return bounds;
}

export function createHistoricalBorderRenderer(planes?:Parameters<typeof CountryFillGPU.create>[2]){
 let gpuTask:Promise<CountryFillGPU>|undefined,loaded:HistoricalBoundaryPeriod|undefined;
 const render=async (ctx:CanvasRenderingContext2D,camera:Camera,state:MapState,timeline:HistoricalTimeline,date:string)=>{
  const period=historicalBoundaryAt(timeline,date);
  if(!period)return;
  const gpu=await (gpuTask??=CountryFillGPU.create(undefined,false,planes));
  if(loaded!==period){
   gpu.init(period.territories.map(territory=>({...territory,bounds:territoryBounds(territory)})));
   loaded=period;
  }
  const {width,height}=state;
  gpu.render(camera,width,height,ctx.canvas.width/width,state,'','',false);
  ctx.save();
  ctx.globalCompositeOperation=gpu.fillComposite;
  ctx.drawImage(gpu.canvas,0,0,width,height);
  ctx.restore();
  return gpu;
 };
 return Object.assign(render,{dispose(){
  void gpuTask?.then(gpu=>gpu.dispose(),()=>{});
  gpuTask=undefined;loaded=undefined;
 }});
}
