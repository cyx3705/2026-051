import {DEG,GlobeCamera} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {Point,Camera} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {EventKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';

export const sealOffset=80;
export const sealRadius=28;
export type EventPin={slot:number;angle:number;kind?:EventKind};
export type PinTarget={coordinates:Point;kind?:EventKind};

// All coordinates here are unprojected lon/lat. Measure clearances in
// design pixels along the full camera path, not just at the first pose.
export function layoutEventPins(reads:readonly PinTarget[],shots:readonly {camera:Camera}[],
 resolution:Point,options:{offset:number;count:number;rightInset:number;
  previews?:{resolution:Point;camera:(camera:Camera)=>Camera}[]}):EventPin[]{
 const {offset,count,rightInset}=options;
 const points=reads.map(s=>s.coordinates);
 const pins:EventPin[]=[];

 const [width,height]=resolution,unit=Math.min(width/1920,height/1080);
 const right=width/unit-rightInset;
 const globe=new GlobeCamera();globe.pitch=0;
 // Pick the pointer direction once, taking into account the other markers
 // for the entire time this event owns its slot, including future arrivals.
 function view([w,h]:Point,camera:(c:Camera)=>Camera){
  const scale=Math.min(w/1920,h/1080);
  const poses=shots.map(s=>{
   globe.syncFromMercator(camera(s.camera));
   return globe.frame(w,h);
  });
  return {poses,scale};
 }
 const main=view(resolution,c=>c);
 const previews=options.previews?.map(v=>view(v.resolution,v.camera))??[];
 // An off-axis globe also rotates relative offsets. Use actual projections
 // when supplied and approximate smaller views by scaling otherwise.
 const views=[main,...previews],scales=previews.length?[1]:[1,.83,.7,.55,.43];

 // Include the outgoing part of the move after a slot starts changing.
 function positions(index:number,first:number,last:number,{poses,scale}=main){
  const [lon,lat]=points[index];
  const path=poses.slice(first+offset,last+offset+2).map(frame=>{
   const p=globe.projectLonLat(lon*DEG,lat*DEG,frame);
   return [p.x/scale,p.y/scale] as Point;
  });
  if(path.length===last-first+2){
   const end=path.at(-1)!,start=path.at(-2)!;
   for(const axis of [0,1])end[axis]=start[axis]+.4*(end[axis]-start[axis]);
  }
  return path;
 }
 // Revisit early choices after the later pin directions are known.
 for(let pass=0;pass<2;pass++)for(const [i,s] of reads.entries()){
  const neighbors:Point[]=[];
  const occupied:Point[]=[];
  const seals:Point[]=[];
  // The emblem travels with the letter until its slot is reused.
  const anchors=s.kind?positions(i,i,i+count):[];
  for(let j=Math.max(0,i-count+1);j<i+count&&j<reads.length;j++){
   if(j===i)continue;
   const first=Math.max(i,j),last=Math.min(i,j)+count;
   for(const pose of views){
    const a=positions(i,first,last,pose),b=positions(j,first,last,pose);
    for(let k=0;k<a.length;k++){
     const x=b[k][0]-a[k][0],y=b[k][1]-a[k][1];
     if(Math.hypot(x,y)>520)continue;
     neighbors.push([x,y]);
     const pin=pins[j];
     if(pin){
      const center:Point=[x+36*Math.sin(pin.angle),y-36*Math.cos(pin.angle)];
      neighbors.push(center);
      for(const z of scales){
       occupied.push([z*x+36*Math.sin(pin.angle),z*y-36*Math.cos(pin.angle)]);
       if(pin.kind)seals.push([z*x+sealOffset*Math.sin(pin.angle),z*y-sealOffset*Math.cos(pin.angle)]);
      }
     }
    }
   }
  }
  let best=Infinity,angle=0;
  for(const n of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6,7,-7,8]){
   const a=n*Math.PI/8,x=36*Math.sin(a),y=-36*Math.cos(a);
   let cost=neighbors.reduce((sum,[u,v])=>sum+Math.max(0,55-Math.hypot(x-u,y-v))**2,Math.abs(n)*6);
   if(anchors.length){
    const dx=sealOffset*Math.sin(a),dy=-sealOffset*Math.cos(a);
    for(const [u,v] of occupied){
     cost+=20*Math.max(0,sealRadius+31-Math.hypot(u-dx,v-dy))**2;
     cost+=Math.max(0,46-Math.hypot(u-x,v-y))**2;
    }
    for(const [u,v] of seals){
     cost+=20*Math.max(0,2*sealRadius+6-Math.hypot(u-dx,v-dy))**2;
     cost+=20*Math.max(0,sealRadius+31-Math.hypot(u-x,v-y))**2;
    }
    for(const [u,v] of anchors){
     const sx=u+dx,sy=v+dy;
     // At the smallest editor zoom the recentered map leaves extra
     // space on the sidebar side. Keep the full film edge check above it.
     const gap=Math.min(sx,right-sx,sy-(sx<565?96:0),height/unit-sy,
      u*.43+dx,(right-u)*.43+48-dx);
     cost+=50*Math.max(0,sealRadius+12-gap)**2;
    }
   }
   if(cost<best){best=cost;angle=a;}
  }
  pins[i]={slot:i%count,angle,...(s.kind?{kind:s.kind}:{})};
 }
 return pins;
}
