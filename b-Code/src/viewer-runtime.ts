import {decodeCombatCountriesBinary} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/country-directory.js';
import {apiFetch,type Bounds,type Camera,type CountryDirectoryEntry,type MapState} from './engine-types.js';
import type {GlobeCamera,GlobeFrame} from './globe-math.js';

export {apiFetch};

export interface RegionReferenceFrame {
 canvas:HTMLCanvasElement|OffscreenCanvas;
 width:number;
 height:number;
}

export function regionTime(state:{regionTimeline?:boolean;regionYear?:number;historicalVideoActive?:boolean;calendarDate?:string}){
 const active=Boolean(state.historicalVideoActive||state.regionTimeline);
 return {active,year:state.regionYear??2000,date:state.calendarDate};
}

export function regionReference(state:{regionTimeline?:boolean;regionYear?:number;historicalVideoActive?:boolean;borders?:boolean;calendarDate?:string}){
 return Boolean(state.borders&&(state.historicalVideoActive||state.regionTimeline));
}

export interface ProjectedEventBox {
 id:string;text:string;wx:number;wy:number;x:number;y:number;alpha:number;designScale:number;
}

export function normalizeEventBoxStyle(style:unknown){return typeof style==='string'?style:'1';}

export class MapEventBoxLayer {
 draw(ctx:CanvasRenderingContext2D,boxes:readonly ProjectedEventBox[],_camera:Camera,_frame:GlobeFrame|null,width:number,height:number,_style:string){
  ctx.save();
  ctx.font='600 13px Georgia, "Noto Serif SC", serif';
  ctx.textBaseline='middle';
  for(const b of boxes){
   if(b.x<0||b.x>width||b.y<0||b.y>height)continue;
   const tw=ctx.measureText(b.text).width;
   ctx.globalAlpha=b.alpha;
   ctx.fillStyle='rgba(244, 239, 228, 0.92)';
   ctx.strokeStyle='#8c6b32';
   ctx.fillRect(b.x-tw/2-8,b.y-12,tw+16,24);
   ctx.strokeRect(b.x-tw/2-8,b.y-12,tw+16,24);
   ctx.fillStyle='#1e2421';
   ctx.fillText(b.text,b.x-tw/2,b.y);
  }
  ctx.restore();
 }
 dispose(){}
}

export interface PackedCountries {
 countries:Array<CountryDirectoryEntry&{
  components:{bounds:Bounds;first:number;count:number}[];
  _binPts:Float32Array;_binRingCounts:Uint32Array;_binRingStarts:Uint32Array;
 }>;
 aliases:Record<string,string>;
}

export interface HistoricalPreviewSnapshot {key:string;meshes:unknown;}

export class CountryFillGPU {
 canvas=document.createElement('canvas');
 gl=this.canvas.getContext('webgl2')!;
 borderOverlay?:HTMLCanvasElement;
 referenceOverlay?:HTMLCanvasElement;
 static async create(_signal?:AbortSignal,_frameUploads=false){return new CountryFillGPU();}
 init(_items:unknown[]){}
 initPacked(_packed:PackedCountries){}
 async stageHistorical(_meshes:unknown,_signal?:AbortSignal){return ()=>{};}
 async stagePacked(_packed:PackedCountries,_signal?:AbortSignal){return ()=>{};}
 render(_cam:Camera,_w:number,_h:number,_dpr:number,_state:MapState,_a:string,_b:string,_c:boolean){}
 hide(){this.canvas.style.display='none';}
 present(){this.canvas.style.display='block';}
 removeCanvases(){this.canvas.remove();}
}

export class HistoricalViewportDetail {
 constructor(private _fetcher:typeof apiFetch){}
 setSnapshot(_gpu?:CountryFillGPU,_key?:string){}
 displayedCountries(_gpu?:CountryFillGPU){return undefined;}
 update(_gpu:CountryFillGPU,_cam:Camera,_view:unknown,_preview:HistoricalPreviewSnapshot,_onready:()=>void){}
}

export async function fetchHistoricalPreview(_year:number,_fetcher:typeof apiFetch,_signal:AbortSignal,_date:string,_prev?:HistoricalPreviewSnapshot):Promise<undefined>{
 return undefined;
}

export async function fetchPackedHistoricalCountries(year:number,fetcher:typeof apiFetch,signal:AbortSignal,date:string){
 const res=await fetcher(`/_engine/regions/snapshot?${new URLSearchParams({year:String(year),date,format:"bin"})}`,{signal});
 if(!res.ok)throw Error(`历史国家数据加载失败 (${res.status})`);
 const buffer=await res.arrayBuffer();
 signal.throwIfAborted();
 const data:PackedCountries=decodeCombatCountriesBinary(buffer);
 return {data,key:res.headers.get('X-Nomos-History-Key')??date,packed:data};
}

export function deferBackgroundUploads(){return ()=>{};}

export interface NomosGPU {
 canvas:HTMLCanvasElement;reliefCanvas?:HTMLCanvasElement;gl:WebGL2RenderingContext;
 globalReady:boolean;hasReliefOverlay:boolean;error?:string;
 refresh(cam:Camera,state:MapState):Promise<void>;
 prepareFieldFrame(cam:Camera,state:MapState,width:number):Promise<void>;
 draw(cam:Camera,state:MapState):void;
}

export interface NomosLineFields {
 canvas:HTMLCanvasElement;referenceFrame?:RegionReferenceFrame;
 prepareLineTiles(cam:Camera,state:MapState,frame:GlobeFrame):Promise<void>;
 prepareBorderFrame(cam:Camera,state:MapState,frame:GlobeFrame):Promise<void>;
 draw(cam:Camera,state:MapState):void;
}

export class NomosCities {
 constructor(_onready:()=>void,_onstatus:(msg:string)=>void){}
 prewarmSurface(){return Promise.resolve();}
 async setHistoricalYear(_year:number){}
 async prepareMinorFrame(_cam:Camera,_state:MapState,_frame:GlobeFrame,_exact:boolean){}
 draw(_ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,_cam:Camera,_state:MapState){}
}

export class SolarGaze {update(_frame:GlobeFrame,_dt:number){}}
export function drawTerrainRelief(ctx:CanvasRenderingContext2D,relief:HTMLCanvasElement|OffscreenCanvas,w:number,h:number){ctx.save();ctx.globalCompositeOperation='hard-light';ctx.drawImage(relief,0,0,w,h);ctx.restore();}
export function ensureRenderSurface(width:number,height:number){let c=document.querySelector<HTMLCanvasElement>('#renderSurface');if(!c){c=document.createElement('canvas');c.id='renderSurface';document.body.append(c);}c.width=width;c.height=height;return c;}
export async function composeMapLayers(paints:Record<string,()=>unknown>){for(const key of ['terrain','territories','frontline','relief','lines','referenceBorders','borders','cities','events']){if(paints[key])await paints[key]();}}
export function hudGroundScale(scale:number,lat:number){return scale*Math.cos(lat);}
export function createSettledHud(canvas:HTMLCanvasElement){return (w:number,h:number,_cam:Camera,_time:number,_ground:number,date?:string)=>{canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');if(ctx&&date){ctx.font='600 14px Georgia, serif';ctx.fillStyle='#f8e6bf';ctx.fillText(date,16,28);}};}
