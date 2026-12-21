import type {Bounds,Camera,CountryDirectoryEntry,MapState} from '../../b-code-共享组件/media/src/engine-types.js';
import {EARTH_R,wrapLon} from '../../b-code-共享组件/media/src/globe-math.js';
import {CountryFillGPU,deferBackgroundUploads,fetchHistoricalPreview,fetchPackedHistoricalCountries,
 HistoricalViewportDetail,type apiFetch,type HistoricalPreviewSnapshot,type PackedCountries} from '../src/viewer-runtime.js';
import {historicalSnapshotDate} from '../contracts/project.js';
import {sharedAdministrativeEdges} from '../../../2026-052-NomosCore/b-code-图引擎/src/administrative-edges.js';
import type {Point} from '../../b-code-共享组件/media/src/engine-types.js';

type CountryShape=CountryDirectoryEntry&{
 rings:Point[][];
 components:{bounds:Bounds;first:number;count:number}[];
 _binPts:Float32Array;
 _binRingCounts:Uint32Array;
 _binRingStarts:Uint32Array;
};

function containsPoint([west,south,east,north]:Bounds,x:number,y:number){
 return x>=west&&x<=east&&y>=south&&y<=north;
}

function containsCountry(country:CountryShape,x:number,y:number){
 if(!containsPoint(country.bounds,x,y))return false;
 const {_binPts:points,_binRingStarts:starts,_binRingCounts:counts}=country;
 for(const {bounds,first,count} of country.components){
  if(!containsPoint(bounds,x,y))continue;
  let inside=false;
  for(let r=first;r<first+count;r++){
   const start=starts[r]*2,end=start+counts[r]*2;
   for(let a=end-2,b=start;b<end;a=b,b+=2){
    const ay=points[a+1],by=points[b+1];
    if((ay>y)!==(by>y)&&x<points[a]+(y-ay)*(points[b]-points[a])/(by-ay))inside=!inside;
   }
  }
  if(inside)return true;
 }
 return false;
}

export function createHistoricalRegionLayer(fetcher:typeof apiFetch,frameUploads=false,onready=()=>{},
 planes?:Parameters<typeof CountryFillGPU.create>[2]){
 let gpu:CountryFillGPU|undefined;
 let gpuTask:Promise<CountryFillGPU>|undefined;
 let paintedKey:string|undefined;
 let loaded:{date:string;key:string;countries:CountryShape[];aliases:Record<string,string>;packed?:PackedCountries}|undefined;
 let previewSnapshot:HistoricalPreviewSnapshot|undefined;
 const detail=new HistoricalViewportDetail(fetcher);
 const lifetime=new AbortController();
 let request:{date:string;controller:AbortController;task:Promise<boolean>}|undefined;
 let catalog:Promise<void>|undefined;
 let changeDates:string[]=[];
 const snapshotDate=(date:string)=>historicalSnapshotDate(date,changeDates);
 return {
  get displayedSnapshot(){return loaded?.date;},
  labelSnapshot(date:string){return loaded?.date===snapshotDate(date)?loaded:undefined;},
  hasCountries(date:string){return loaded?.date===snapshotDate(date)&&loaded.countries.length>0;},
  countyEdges(date:string){
   if(loaded?.date===snapshotDate(date)&&Number(loaded.date.slice(0,4))<2000)return sharedAdministrativeEdges(loaded.countries);
  },
  async load(calendarDate:string,beforePublish?:(signal:AbortSignal)=>Promise<void>){
   catalog??=fetcher('/_engine/regions/catalog',{signal:lifetime.signal}).then(async response=>{
    if(!response.ok)throw Error('历史行政分区目录载入失败');
    changeDates=(await response.json()).changeDates??[];
   }).catch(error=>{catalog=undefined;throw error;});
   await catalog;
   lifetime.signal.throwIfAborted();
   const date=snapshotDate(calendarDate);
   if(request?.date===date){await request.task;return false;}
   request?.controller.abort();
   if(loaded?.date===date)return false;
   const controller=new AbortController();
   const task=(async()=>{
    try{
     const year=Number(date.slice(0,4));
     gpuTask??=CountryFillGPU.create(lifetime.signal,frameUploads,planes).then(surface=>gpu=surface).catch(error=>{
      gpuTask=undefined;
      throw error;
     });
     const previewTask=frameUploads&&year<2000
      ?fetchHistoricalPreview(year,fetcher,controller.signal,date,previewSnapshot):Promise.resolve(undefined);
     const [preview,renderer]=await Promise.all([previewTask,gpuTask]);
     const full=preview?undefined:await fetchPackedHistoricalCountries(year,fetcher,controller.signal,date);
     const {data,key}=(preview??full)!;
     controller.signal.throwIfAborted();
     await beforePublish?.(controller.signal);
     controller.signal.throwIfAborted();
     let commit:(()=>void)|undefined;
     if(frameUploads&&paintedKey!==key){
      const resume=deferBackgroundUploads();
      try{commit=preview?await renderer.stageHistorical(preview.meshes,controller.signal):await renderer.stagePacked(full!.packed,controller.signal);}
      finally{resume();}
     }
     if(commit){
      await beforePublish?.(controller.signal);
      controller.signal.throwIfAborted();
      commit();
      paintedKey=key;
     }
     detail.setSnapshot(renderer,preview?.key);
     if(preview)previewSnapshot=preview;
     loaded={date,key,countries:data.countries,aliases:data.aliases,packed:full?.packed};
     return true;
    }finally{
     if(request?.controller===controller)request=undefined;
    }
   })();
   request={date,controller,task};
   return task;
  },
  countries(date:string){
   const data=loaded;
   if(data?.date!==snapshotDate(date))return;
   return data.countries.map(({id,name})=>({id,name:data.aliases[id]??name}));
  },
  bounds(date:string,id:string){
   if(loaded?.date!==snapshotDate(date))return;
   return loaded.countries.find(country=>country.id===id)?.bounds;
  },
  countryAt(date:string,x:number,y:number){
   if(loaded?.date!==snapshotDate(date))return;
   x=wrapLon(x/EARTH_R)*EARTH_R;
   // Smaller enclaves are drawn last, so pick from the top of the stack.
   const countries=detail.displayedCountries(gpu)??loaded.countries;
   for(let i=countries.length-1;i>=0;i--){
    const shape=countries[i];
    if(containsCountry(shape,x,y))return shape.id;
   }
  },
  draw(ctx:CanvasRenderingContext2D,camera:Camera,state:MapState,date:string){
   if(!gpu||!state.regionFill||loaded?.date!==snapshotDate(date)||!loaded.countries.length){
    gpu?.hide();
    return;
   }
   if(paintedKey!==loaded.key&&loaded.packed){gpu.initPacked(loaded.packed);paintedKey=loaded.key;}
   const {width,height}=state;
   const view={...state,highlightCountry:undefined,highlightColor:undefined,soloHighlight:false};
   if(previewSnapshot?.key===loaded.key&&previewSnapshot)detail.update(gpu,camera,view,previewSnapshot,onready);
   gpu.render(camera,width,height,ctx.canvas.width/width,view,'','',false);
   if(state.liveComposite){
    gpu.canvas.id='historicalRegionsMap';
    gpu.canvas.setAttribute('aria-hidden','true');
    const reference=gpu.referenceOverlay;
    if(reference)reference.id='historicalRegionReference';
    gpu.present();
    return;
   }
   ctx.save();
   ctx.globalCompositeOperation=gpu.fillComposite;
   ctx.drawImage(gpu.canvas,0,0,width,height);
   ctx.restore();
   return gpu;
  },
  dispose(){lifetime.abort();request?.controller.abort();detail.setSnapshot(gpu);gpu?.removeCanvases();gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext();loaded=undefined;previewSnapshot=undefined;},
 };
}
