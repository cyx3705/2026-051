import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA} from '../src/paths.js';
import type {CityStats,PhotoFilmScene} from '../contracts/photo-video.js';
import {selectionRows,step,width,height,type Rows} from './film-grid.js';

type Anchor=[cell:number,name:string,lon:number,lat:number,labelWeight:number];
type UrbanField={year:number;cells:Uint32Array;counts:Float32Array;names:Anchor[]};

function contains(rows:Rows,cell:number){
 const xs=rows.get(Math.floor(cell/width));
 if(!xs)return false;
 const x=cell%width;
 for(let i=0;i<xs.length;i+=2){
  if(xs[i]>x)return false;
  if(xs[i+1]>x)return true;
 }
 return false;
}

// Clip first. A removed corridor can split an urban centre, while an added
// corridor can join two formerly separate cities across an old state border.
export function rankCities(rows:Rows,{year,cells,counts,names}:UrbanField):CityStats|undefined{
 const populationByCell=new Map<number,number>();
 for(let i=0;i<cells.length;i++){
  if(!contains(rows,cells[i]))continue;
  if(!Number.isFinite(counts[i])||counts[i]<0)throw Error('城区人口无效');
  populationByCell.set(cells[i],counts[i]);
 }
 const remaining=new Set(populationByCell.keys()),anchors=new Map<number,number>();
 names.forEach(([cell,,lon,lat],i)=>{
  if(remaining.has(cell)&&!anchors.has(cell)&&contains(rows,Math.floor((90-lat)/step)*width+Math.floor((lon+180)/step)))anchors.set(cell,i);
 });
 const ranked:CityStats['top']=[];
 const queue:number[]=[];
 function visit(id:number){if(remaining.delete(id))queue.push(id);}
 for(const first of remaining){
  let population=0,peak=first;
  const labels:number[]=[];
  visit(first);
  while(queue.length){
   const cell=queue.pop()!,x=cell%width;
   population+=populationByCell.get(cell)!;
   if(populationByCell.get(cell)!>populationByCell.get(peak)!)peak=cell;
   const label=anchors.get(cell);
   if(label!==undefined)labels.push(label);
   visit(cell-width);visit(cell+width);
   visit(x===0?cell+width-1:cell-1);
   visit(x===width-1?cell-width+1:cell+1);
  }
  if(population<50000)continue;
  labels.sort((a,b)=>a-b);
  const point=names[labels[0]];
  const lon=point?.[2]??((peak%width+.5)*step-180),lat=point?.[3]??(90-(Math.floor(peak/width)+.5)*step);
  // Identify polycentric areas by two prominent places. Legacy map weights
  // only select the label, independently of the 2025 population ranking.
  const second=labels.slice(1).map(i=>names[i]).find(([,name,x,y,weight])=>
   name!==point[1]&&weight>=Math.max(250000,point[4]*.2)&&Math.hypot((x-lon)*Math.cos(lat*Math.PI/180),y-lat)>.08);
  const name=point?point[1]+(second?'－'+second[1]:''):'未命名城区';
  ranked.push({name,lon,lat,population});
 }
 ranked.sort((a,b)=>b.population-a.population||a.lon-b.lon||a.lat-b.lat);
 if(ranked.length)return {year,top:ranked.slice(0,8)};
}

export async function cityStats(scene:PhotoFilmScene,signal:AbortSignal){
 const prefix=join(DATA,'城市场','urban-2025');
 const [meta,raw]=await Promise.all([readFile(prefix+'.json',{encoding:'utf8',signal}),readFile(prefix+'.bin',{signal})]);
 const info=JSON.parse(meta);
 if(info.year!==2025||info.width!==width||info.height!==height||!Number.isSafeInteger(info.count)||info.count<=0||
   info.count*8!==raw.length||!Array.isArray(info.names)||createHash('sha256').update(raw).digest('hex')!==info.sha256)throw Error('城市场格式或校验值不符');
 const cells=new Uint32Array(raw.buffer,raw.byteOffset,info.count);
 const counts=new Float32Array(raw.buffer,raw.byteOffset+4*info.count,info.count);
 return rankCities(selectionRows(scene),{year:info.year,cells,counts,names:info.names});
}
