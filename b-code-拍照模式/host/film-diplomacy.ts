import {decodeCountriesBinary} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/country-directory.js';
import {SettlementIndex} from '../../../2026-052-NomosCore/b-code-图引擎/src/settlement-index.js';
import {photoOwnership,type PhotoPoint as Point} from '../contracts/country-photo.js';
import type {FilmMarker,PhotoFilmScene} from '../contracts/photo-video.js';
import {seaLimitKm,type DiplomacyMap,type Neighbor} from '../../b-code-共享组件/media/contracts/diplomacy.js';
import {radius,rad} from './film-grid.js';

interface Country {id:string;name:string;neighbors:string[];bounds:number[];rings:Point[][]}
interface Atlas {countries:Country[];countryCodes:Record<string,string>}
const earth=6371.0088,world=2*Math.PI*radius;
const wrap=(x:number)=>x-world*Math.round(x/world);
const lat=(y:number)=>Math.atan(Math.sinh(y/radius));
const longitude=(x:number)=>wrap(x)/radius/rad;
const point=(lon:number,y:number):Point=>[lon*rad*radius,Math.asinh(Math.tan(y*rad))*radius];
const vector=(x:number,y:number)=>{
 const a=x/radius,b=lat(y),r=earth*Math.cos(b);
 return [r*Math.cos(a),r*Math.sin(a),earth*Math.sin(b)];
};
type Shore={pos:number[];anchor:Point};
const boxKey=(x:number,y:number,z:number)=>((x+32)*64+y+32)*64+z+32;
const box=(v:number)=>Math.floor(v/seaLimitKm);

// Sample both sides of actual polygon edges, so a transferred province can
// create or remove a neighbor. Check intervening land along the sea crossing.
export function diplomacyGeography(scene:PhotoFilmScene,data:Atlas){
 const subject=scene.subjectId!;
 const {countries:owners,regions}=photoOwnership(scene.photoEdits??[]);
 const owner=(id:string)=>owners.get(id)??id;
 // Match resolvePhotoSubject: the first directory code is the canonical
 // footprint. A later alias must not replace it in the map or the chart.
 const codes=new Map<string,string>();
 for(const [iso,id] of Object.entries(data.countryCodes))if(!codes.has(id))codes.set(id,iso);
 const countries=data.countries.filter(c=>owner(c.id)===c.id&&c.id!==subject)
  .map(c=>({id:c.id,name:c.name||c.id,iso:codes.get(c.id)!}));
 for(const id of new Set([...owners.values(),...regions.map(r=>r.destination)])){
  if(id!==subject&&!codes.has(id))countries.push({id,iso:id,name:scene.customNames?.[id]??'自建国家'});
 }
 const catalog=new Map(countries.map(c=>[c.id,c]));
 let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
 for(const ring of scene.rings)for(const [x,y] of ring){
  west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);
 }
 const pad=(seaLimitKm+20)*1000/Math.max(.08,Math.cos(Math.max(Math.abs(lat(south)),Math.abs(lat(north)))+.055));
 const near=([w,s,e,n]:number[])=>s<=north+pad&&n>=south-pad&&[-world,0,world].some(d=>w+d<=east+pad&&e+d>=west-pad);
 const local=data.countries.filter(c=>near(c.bounds));
 const index=new SettlementIndex(local.map(c=>c.id));
 for(const c of local)for(const ring of c.rings)index.addRing(c.id,ring);
 const changes=regions.map(({geometry,destination})=>{
  const shape=new SettlementIndex([destination]);
  for(const ring of geometry.flat())shape.addRing(destination,ring);
  return shape;
 }).reverse();
 function at(x:number,y:number){
  x=wrap(x);
  for(const shape of changes){const id=shape.ownerAt(x,y,'');if(id)return id;}
  return owner(index.ownerAt(x,y,''));
 }
 const neighbors=new Map<string,Neighbor>();
 const cells=new Map<number,Shore[]>();
 const needsLand=new Set(local.filter(c=>owner(c.id)===subject).flatMap(c=>c.neighbors.map(owner)));
 function openWater(a:number[],b:number[],km:number){
  // Normalized chord interpolation follows the shorter great-circle arc.
  const steps=Math.max(3,Math.ceil(km/2));
  for(let i=1;i<steps;i++){
   const u=i/steps,x=a[0]*(1-u)+b[0]*u,y=a[1]*(1-u)+b[1]*u,z=a[2]*(1-u)+b[2]*u;
   if(at(radius*Math.atan2(y,x),radius*Math.asinh(z/Math.hypot(x,y))))return false;
  }
  return true;
 }
 function record(id:string,kind:Neighbor['kind'],km:number,[x,y]:Point){
  const country=catalog.get(id);
  if(!country)return;
  neighbors.set(id,{...country,kind,km,lon:longitude(x),lat:lat(y)/rad});
 }
 function matchSea(id:string,p:Shore){
  if(neighbors.get(id)?.kind==='land')return;
  const [x,y,z]=p.pos,[i,j,k]=p.pos.map(box);
  let best=neighbors.get(id)?.km??seaLimitKm+1e-8;
  for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++)for(let c=k-1;c<=k+1;c++){
   const sites=cells.get(boxKey(a,b,c));
   if(!sites)continue;
   for(const site of sites){
    const v=site.pos,d2=(x-v[0])**2+(y-v[1])**2+(z-v[2])**2;
    if(d2>=best*best)continue;
    const km=2*earth*Math.asin(Math.sqrt(d2)/(2*earth));
    if(km>=best||!openWater(v,p.pos,km))continue;
    best=km;record(id,'sea',km,p.anchor);
   }
  }
 }
 function scan(rings:Point[][],own:boolean){
  for(const ring of rings){
   let a=ring.at(-1)!,last:Point|undefined;
   for(const b of ring){
    const [x,y]=a,dx=b[0]-x,dy=b[1]-y; a=b;
    const length=Math.hypot(dx,dy);
    if(!length||Math.abs(dx)>world/2||!near([Math.min(x,b[0]),Math.min(y,b[1]),Math.max(x,b[0]),Math.max(y,b[1])]))continue;
    const unit=Math.cosh(y/radius),count=Math.ceil(length/(3000*unit));
    for(let i=0;i<count;i++){
     const u=(i+.5)/count,mx=x+dx*u,my=y+dy*u;
     const nx=-dy/length*unit,ny=dx/length*unit;
     const left=at(mx+nx*35,my+ny*35),right=at(mx-nx*35,my-ny*35);
     if(left===right)continue;
     const inside=left===subject||right===subject;
     const id=inside?(left===subject?right:left):left||right;
     if(inside&&id){
      if(!neighbors.has(id)||neighbors.get(id)!.kind==='sea')record(id,'land',0,[mx+(left===id?35:-35)*nx,my+(left===id?35:-35)*ny]);
      continue;
     }
     if(left&&right||own!==inside||(!own&&(!catalog.has(id)||neighbors.get(id)?.kind==='land')))continue;
     if(last&&Math.hypot(mx-last[0],my-last[1])<1500*unit)continue;
     last=[mx,my];
     const sign=left?1:-1;
     const p:Shore={pos:vector(mx,my),anchor:[mx+sign*nx*35,my+sign*ny*35]};
     if(own){
      const [i,j,k]=p.pos.map(box),key=boxKey(i,j,k);
      if(!cells.has(key))cells.set(key,[]);
      cells.get(key)!.push(p);
     }else matchSea(id,p);
    }
   }
  }
 }
 function discover():DiplomacyMap{
  scan(scene.rings,true);
  for(const change of regions)scan(change.geometry.flat(),true);
  for(const c of local)if(owner(c.id)!==subject&&(cells.size||needsLand.has(owner(c.id))))scan(c.rings,false);
  if(cells.size)for(const change of regions)scan(change.geometry.flat(),false);
  // Prefer anchors safely inland for labels and the initial marker suggestions.
  for(const n of neighbors.values()){
   const [x,y]=point(n.lon,n.lat);
   for(const km of [35,15,5,1]){
    let found=false;
    for(let i=0;i<12;i++){
     const angle=i*Math.PI/6,r=km*1000*Math.cosh(y/radius);
     const px=x+Math.cos(angle)*r,py=y+Math.sin(angle)*r;
     if(at(px,py)!==n.id)continue;
     // Keep names clear of borders. A point on a long, straight boundary may
     // still be near it after a displacement parallel to that boundary.
     const margin=.65*r;
     if(km>1&&[at(px-margin,py),at(px+margin,py),at(px,py-margin),at(px,py+margin)].some(v=>v!==n.id))continue;
     n.lon=longitude(px);n.lat=lat(py)/rad;found=true;break;
    }
    if(found)break;
   }
   n.km=+n.km.toFixed(1);
  }
  return {countries,neighbors:[...neighbors.values()].sort((a,b)=>a.km-b.km||a.iso.localeCompare(b.iso))};
 }
 function check(points:FilmMarker[],map:DiplomacyMap){
  const seen=new Set<string>();
  for(const p of points){
   const id=at(...point(p.lon,p.lat));
   const neighbor=map.neighbors.find(n=>n.id===id);
   if(!neighbor&&(map.neighbors.length||id!==subject))throw Error(p.name+' 须落在外交周边名单对应的国土内，无邻国时请用境内外交地点');
   seen.add(id);
  }
  if(map.neighbors.length>1&&seen.size<2)throw Error('外交事件请分别讲至少两个不同的邻国');
 }
 return {discover,check};
}
export async function diplomaticAtlas(scene:PhotoFilmScene,origin:string,signal:AbortSignal){
 const response=await fetch(origin+'/_engine/regions/snapshot?year=2000&format=bin',{signal});
 if(!response.ok)throw Error('无法加载外交邻国边界');
 return diplomacyGeography(scene,decodeCountriesBinary(await response.arrayBuffer()));
}
