import {EARTH_R,GlobeCamera,MERCATOR_WORLD_WIDTH,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {BoundsIndex} from '../../../2026-052-NomosCore/b-code-图引擎/src/spatial-index.js';
import type {Bounds,Camera,Point} from '../../b-code-共享组件/media/src/engine-types.js';
import type {PhotoPolygons} from '../contracts/country-photo.js';

export interface IslandBox {
 rect:Bounds;
 camera:Camera;
 width:number;
 height:number;
 frame:GlobeFrame|null;
}

interface Ring {
 start:number;
 end:number;
 bounds:Bounds;
 mainland:boolean;
 bands?:Map<number,number[]>;
}

// The coastline stream includes inland water and has mixed winding. Determine
// nesting from the actual shoreline, independently of the date or painted owner.
export function islandSelector(buffer:ArrayBuffer){
 const data=new DataView(buffer);
 const coord=(offset:number)=>data.getFloat64(offset,true);
 const rings:Ring[]=[];
 const band=(y:number)=>Math.floor(y/32000);
 let offset=4;
 const count=data.getUint32(0,true);
 for(let r=0;r<count;r++){
  const n=data.getUint32(offset,true),start=offset+4,end=start+n*16;
  offset=end;
  if(n<4||coord(start)!==coord(end-16)||coord(start+8)!==coord(end-8))continue;
  let w=Infinity,s=Infinity,e=-Infinity,h=-Infinity;
  let area=0,prevX=coord(start),prevSin=Math.tanh(coord(start+8)/EARTH_R);
  const bands=n>1024?new Map<number,number[]>():undefined;
  for(let i=start;i<end;i+=16){
   const x=coord(i),y=coord(i+8);
   w=Math.min(w,x);e=Math.max(e,x);s=Math.min(s,y);h=Math.max(h,y);
   const sin=Math.tanh(y/EARTH_R);
   area+=(x-prevX)*(sin+prevSin);
   prevX=x;prevSin=sin;
   if(bands&&i>start){
    const a=band(coord(i-8)),b=band(y);
    for(let k=Math.min(a,b);k<=Math.max(a,b);k++){
     const edges=bands.get(k);
     if(edges)edges.push(i);
     else bands.set(k,[i]);
    }
   }
  }
  // Spherical area separates Greenland from Australia even on a polar view.
  rings.push({start,end,bounds:[w,s,e,h],bands,mainland:Math.abs(area)*EARTH_R/2>3e12});
 }
 const index=new BoundsIndex(rings.map(r=>r.bounds));
 function contains(r:Ring,x:number,y:number){
  let inside=false;
  const cross=(i:number)=>{
   const a=coord(i-8),b=coord(i+8);
   if((a>y)!==(b>y)&&x<coord(i-16)+(y-a)*(coord(i)-coord(i-16))/(b-a))inside=!inside;
  };
  if(r.bands)r.bands.get(band(y))?.forEach(cross);
  else for(let i=r.start+16;i<r.end;i+=16)cross(i);
  return inside;
 }
 function points(r:Ring){
  const ring:Point[]=[];
  for(let i=r.start;i<r.end;i+=16)ring.push([coord(i),coord(i+8)]);
  return ring;
 }
 const globe=new GlobeCamera();
 return ({rect:[left,top,right,bottom],camera,width,height,frame}:IslandBox):PhotoPolygons=>{
  const selected=new Map<Ring,Point[][]>();
  const holes:[Ring,Ring][]=[];
  function enclosed(r:Ring){
   const [w,s,e,n]=r.bounds;
   if(r.mainland||s< -20100000||n>20100000)return false;
   if(!frame){
    const shift=Math.round((camera.x-(w+e)/2)/MERCATOR_WORLD_WIDTH)*MERCATOR_WORLD_WIDTH;
    return width/2+(w+shift-camera.x)/camera.scale>=left&&width/2+(e+shift-camera.x)/camera.scale<=right&&
      height/2+(camera.y-n)/camera.scale>=top&&height/2+(camera.y-s)/camera.scale<=bottom;
   }
   for(let i=r.start;i<r.end;i+=16){
    const p=globe.projectMercator(coord(i),coord(i+8),frame);
    if(!p.visible||p.x<left||p.x>right||p.y<top||p.y>bottom)return false;
   }
   return true;
  }
  for(const ring of rings){
   if(!enclosed(ring))continue;
   const x=coord(ring.start),y=coord(ring.start+8);
   let depth=0,parent:Ring|undefined,span=Infinity;
   for(const j of index.query([x,y,x,y])){
    const outer=rings[j];
    if(outer===ring||!contains(outer,x,y))continue;
    depth++;
    const [w,s,e,n]=outer.bounds;
    if((e-w)*(n-s)<span){parent=outer;span=(e-w)*(n-s);}
   }
   if(depth%2===0)selected.set(ring,[points(ring)]);
   else if(parent)holes.push([parent,ring]);
  }
  for(const [outer,hole] of holes)selected.get(outer)?.push(points(hole));
  return [...selected.values()];
 };
}
