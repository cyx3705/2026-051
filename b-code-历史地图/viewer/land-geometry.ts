import type {Camera} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,lonLatToMercator,wrapLon,EARTH_R,type GlobeFrame,type GlobeCamera} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

type Point=[number,number];
export type Geometry={type:'Polygon';coordinates:Point[][]}|{type:'MultiPolygon';coordinates:Point[][][]}|
 {type:'Point';coordinates:Point}|{type:'LineString';coordinates:Point[]}|{type:'MultiLineString';coordinates:Point[][]};
export type Pose={globe:GlobeCamera;globeFrame?:GlobeFrame|null;camera:Camera};
export function project(geom:Geometry,pose:Pose,width:number,height:number){
 const {globe,globeFrame:f,camera}=pose;
 const path=new Path2D();
 const screen=([lon,lat]:Point)=>{
  if(f)return globe.projectLonLat(lon*DEG,lat*DEG,f);
  const p=lonLatToMercator(lon*DEG,lat*DEG);
  return {x:width/2+wrapLon((p.x-camera.x)/EARTH_R)*EARTH_R/camera.scale,
   y:height/2-(p.y-camera.y)/camera.scale,visible:true};
 };
 const line=geom.type==='LineString'||geom.type==='MultiLineString';
 const rings=geom.type==='MultiPolygon'?geom.coordinates.flat():geom.type==='Polygon'||geom.type==='MultiLineString'?geom.coordinates:
  geom.type==='LineString'?[geom.coordinates]:[[geom.coordinates]];
 let biggest=0,anchor:Point|undefined,partial=false;
 for(const ring of rings){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,open=false,previous=0;
  for(const ll of ring){
   const p=screen(ll);
   if(!p.visible){open=false;partial=true;continue;}
   if(geom.type==='Point'){path.arc(p.x,p.y,4,0,Math.PI*2);anchor=[p.x,p.y];break;}
   if(!f&&open&&Math.abs(p.x-previous)>Math.PI*EARTH_R/camera.scale){open=false;partial=true;}
   if(open)path.lineTo(p.x,p.y);else path.moveTo(p.x,p.y);
   open=true;previous=p.x;
   left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
  }
  if(open&&!line&&!partial)path.closePath();
  if(open&&right-left>biggest){
   biggest=right-left;
   anchor=[(right+left)/2,(top+bottom)/2];
  }
 }
 return {path,anchor,span:biggest,fill:!line&&!partial};
}
