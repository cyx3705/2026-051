import type {MapLayerFlags,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {DEG,GlobeCamera,lonLatToMercator,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import type {Camera,FrameConfig,Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {defaultSunsetAt,sunsetLongitudeForView} from '../../b-code-共享组件/media/src/globe-math.js';
import {filmSunLongitude} from '../../b-code-拍照模式/contracts/film-lighting.js';
import type {HistoryFootprint} from '../contracts/journey.js';
import type {HistoricalTimeline} from '../contracts/project.js';

export interface HistoricalShot {
 camera:Camera;
 globe:GlobeCamera;
}

// Use the complete project even for a slice. Panning to an event must not
// move the sun, and daylight must cover both early and later mainland borders.
export function historicalFilmLighting(t:HistoricalTimeline,camera:Camera,periods:HistoryFootprint[]=[]){
 const overlaps=(start:string,until:string)=>start<=t.endDate&&t.startDate<until;
 const border:Point[]=[];
 for(const period of periods){
  if(!overlaps(period.start,period.until))continue;
  for(const [lon,lat] of period.outline){
   const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
   border.push([x,y]);
  }
 }
 if(!border.length&&!t.regionCountry){
  for(const period of t.boundaries??[]){
   if(!overlaps(period.from,period.until))continue;
   for(const area of period.territories)for(const ring of area.rings)for(const point of ring)border.push(point);
  }
 }
 const sunLon=border.length?filmSunLongitude(border):sunsetLongitudeForView(camera,...t.resolution,defaultSunsetAt*2-1);
 return {globeLighting:'solar' as const,sunLon,sunLonFromScene:false};
}

// Preserve the host view, including new field flags. Only translate old Studio
// spelling when a caller did not already provide the corresponding host key.
export function historicalFrameView(config:FrameConfig):MapViewSettings{
 const {layers={},historyDate:_,camera,...view}=config as FrameConfig&{historyDate?:string|null};
 const flags:MapLayerFlags={...layers};
 for(const key of ['height','landscape','economy','population','ethnicity','water','traffic','divides','events'] as const){
  const legacy=layers[key+'Overlay']??(key==='events'?layers.eventOverlay:undefined);
  if(flags[key]===undefined&&typeof legacy==='boolean')flags[key]=legacy;
 }
 if(flags.regionFill===undefined&&typeof config.regionFill==='boolean')flags.regionFill=config.regionFill;
 // seekHistoryDate owns the snapshot. Reapplying a saved calendar date here
 // would discard the host's effective snapshot date on every video frame.
 return {...view,layers:flags,projection:'globe',globePitch:0};
}

// Some GPU paths return black outside the Mercator texture. Only extend
// sea colour into missing Arctic pixels, without replacing painted pixels.
export function extendArcticWater(terrain:OffscreenCanvas|HTMLCanvasElement,globe:GlobeCamera,frame:GlobeFrame){
 const pole=globe.projectLonLat(0,Math.PI/2,frame);
 if(!pole.visible)return;
 // Leave space for the texture's last filtered texels just below 85°.
 const rimLatitude=84.4*DEG;
 const rim=Array.from({length:48},(_,i)=>globe.projectLonLat(i*Math.PI/24,rimLatitude,frame));
 const sx=terrain.width/frame.width,sy=terrain.height/frame.height;
 const samples=rim.filter(p=>p.visible&&p.x>=0&&p.x<frame.width&&p.y>=0&&p.y<frame.height);
 if(samples.length<3)return;
 const x=Math.max(0,Math.floor(Math.min(...samples.map(p=>p.x))*sx)-2);
 const y=Math.max(0,Math.floor(Math.min(...samples.map(p=>p.y))*sy)-2);
 const right=Math.min(terrain.width,Math.ceil(Math.max(...samples.map(p=>p.x))*sx)+2);
 const bottom=Math.min(terrain.height,Math.ceil(Math.max(...samples.map(p=>p.y))*sy)+2);
 const ctx=terrain.getContext('2d');
 if(!ctx||!('getImageData' in ctx))return;
 const image=ctx.getImageData(x,y,right-x,bottom-y);
 const {data,width,height}=image;
 const water=samples.map(p=>{
  const u=Math.floor(p.x*sx)-x,v=Math.floor(p.y*sy)-y;
  return {u,v,k:4*(v*width+u)};
 }).filter(({k})=>data[k]+data[k+1]+data[k+2]>0);
 if(!water.length)return;
 let changed=false;
 for(let v=0;v<height;v++)for(let u=0;u<width;u++){
  const i=4*(v*width+u);
  if(data[i]||data[i+1]||data[i+2])continue;
  const pt=globe.unproject((x+u+.5)/sx,(y+v+.5)/sy,frame);
  if(!pt.hit||pt.lat<rimLatitude)continue;
  let r=0,g=0,b=0,total=0;
  for(const p of water){
   const w=1/(1+(p.u-u)**2+(p.v-v)**2);
   r+=data[p.k]*w;g+=data[p.k+1]*w;b+=data[p.k+2]*w;total+=w;
  }
  data[i]=r/total;data[i+1]=g/total;data[i+2]=b/total;
  changed=true;
 }
 if(changed)ctx.putImageData(image,x,y);
}
