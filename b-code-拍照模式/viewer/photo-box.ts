import {GlobeCamera,MERCATOR_WORLD_WIDTH,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import type {Bounds,Camera,Point} from '../../b-code-共享组件/media/src/engine-types.js';
import type {PhotoEdit} from '../contracts/country-photo.js';

export interface PhotoBox {
 rect:Bounds;
 camera:Camera;
 width:number;
 height:number;
 frame:GlobeFrame|null;
}

// The native query sees a conservative Mercator envelope. On a tilted globe
// its corners alone cannot determine which faces fit the screen rectangle.
export function regionBox({rect:[l,t,r,b],camera,width,height,frame}:PhotoBox){
 const globe=new GlobeCamera();
 const world=MERCATOR_WORLD_WIDTH;
 const wrap=(x:number)=>x-world*Math.round(x/world);
 const bounds:Bounds=[Infinity,Infinity,-Infinity,-Infinity];
 const add=(x:number,y:number)=>{
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
 };
 if(frame){
  // Sample all four curved edges, including the middle of each edge.
  for(let i=0;i<=32;i++){
   const x=l+(r-l)*i/32,y=t+(b-t)*i/32;
   for(const [u,v] of [[x,t],[x,b],[l,y],[r,y]]){
    const p=globe.unproject(u,v,frame);
    if(!p.hit)throw Error('请把选框移到地球可见范围内。');
    add(p.x,p.y);
   }
  }
  const pad=Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1])*.02;
  bounds[0]-=pad;bounds[1]-=pad;bounds[2]+=pad;bounds[3]+=pad;
 }else{
  const x=wrap(camera.x+((l+r-width)/2)*camera.scale),half=(r-l)*camera.scale/2;
  add(x-half,camera.y+(height/2-b)*camera.scale);
  add(x+half,camera.y+(height/2-t)*camera.scale);
 }
 const [west,south,east,north]=bounds;
 if(west< -world/2||east>world/2||east-west>world/2)throw Error('请在日期变更线两侧分别框选。');
 if(south< -20100000||north>20100000)throw Error('请在地图有效范围内框选。');
 const point:Point=[(west+east)/2,(south+north)/2];
 const radius=Math.hypot(east-west,north-south)/2+16000;
 if(radius>1000000)throw Error('范围过大，请放大地图后分次框选。');
 const enclosed=([outer]:Point[][])=>!frame||outer.every(([x,y])=>{
  const p=globe.projectMercator(x,y,frame);
  return p.visible&&p.x>=l&&p.x<=r&&p.y>=t&&p.y<=b;
 });
 return {point,bounds,radius,enclosed};
}

// A historical province edit can follow a reference perimeter omitted from
// the dated county network. Keep those saved dividers when filling a gap.
export function appendProvinceEdits(reference:number[],edits:readonly PhotoEdit[],[w,s,e,n]:Bounds){
 for(const edit of edits){
  if(edit.level!==1)continue;
  for(const polygon of edit.geometry)for(const ring of polygon)for(let i=1;i<ring.length;i++){
   const [x,y]=ring[i-1],[u,v]=ring[i];
   if(Math.max(x,u)<w||Math.min(x,u)>e||Math.max(y,v)<s||Math.min(y,v)>n)continue;
   reference.push(x,y,u,v);
  }
 }
}
