import {densityCells,detailCellArea} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
export {densityCells};
import {photoOwnership,type PhotoPoint} from '../contracts/country-photo.js';
import type {PhotoFilmScene} from '../contracts/photo-video.js';
import type {FileHandle} from 'node:fs/promises';

export const width=32768,height=width/2,tile=256,step=360/width,radius=6378137;
export const rad=Math.PI/180;
export const column=(x:number)=>(x/radius/rad+180)/step;
export const row=(y:number)=>(90-Math.atan(Math.sinh(y/radius))/rad)/step;
const mercatorY=(j:number)=>radius*Math.asinh(Math.tan((90-(j+.5)*step)*rad));
const center=(v:number)=>Math.ceil(v-.5);
export type Rows=Map<number,number[]>;

// Pixel centres in the native geographic grid, intersections on the original Mercator segments.
export function gridRows(rings:PhotoPoint[][]):Rows{
 const rows:Rows=new Map();
 for(const ring of rings){
  let a=ring[ring.length-1];
  for(const b of ring){
   const [top,bottom]=a[1]>b[1]?[a,b]:[b,a];
   a=b;
   const end=Math.min(height,center(row(bottom[1])));
   for(let j=Math.max(0,center(row(top[1])));j<end;j++){
    const t=(mercatorY(j)-top[1])/(bottom[1]-top[1]);
    const x=center(column(top[0]+(bottom[0]-top[0])*t));
    if(!rows.has(j))rows.set(j,[]);
    rows.get(j)!.push(Math.max(0,Math.min(width,x)));
   }
  }
 }
 for(const xs of rows.values())xs.sort((a,b)=>a-b);
 return rows;
}

// Use the same spherical area for the whole footprint and the province breakdown.
export function cellAreaKm2(j:number){
 return detailCellArea(90,j,step*3600);
}
export function gridAreaKm2(rows:Rows){
 let total=0;
 for(const [j,xs] of [...rows].sort((a,b)=>a[0]-b[0])){
  let cells=0;
  for(let i=0;i<xs.length;i+=2)cells+=xs[i+1]-xs[i];
  total+=cells*cellAreaKm2(j);
 }
 return total;
}

// Integrate density in the same order as the administrative breakdown.
export async function gridPopulation(file:FileHandle,rows:Rows,signal?:AbortSignal){
 const read=gridReader(file,2),line=new Float32Array(width*2),people=new Float64Array(width);
 let total=0;
 for(const [j,xs] of [...rows].sort((a,b)=>a[0]-b[0])){
  signal?.throwIfAborted();
  await read(j,xs,line);
  densityCells(line,xs,cellAreaKm2(j),people,2);
  for(let i=0;i<xs.length;i+=2)for(let x=xs[i];x<xs[i+1];x++){
   const n=people[x];
   if(Number.isFinite(n)&&n>0)total+=n;
  }
 }
 return total;
}

// Sparse fields store cell IDs in row-major order. Convert the footprint into
// half-open index ranges without materialising a worldwide raster.
export function sparseRanges(cells:Uint32Array,rows:Rows){
 function lowerBound(id:number){
  let lo=0,hi=cells.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1;
   if(cells[mid]<id)lo=mid+1;else hi=mid;
  }
  return lo;
 }
 const ranges:number[]=[];
 for(const [j,xs] of [...rows].sort((a,b)=>a[0]-b[0])){
  for(let i=0;i<xs.length;i+=2){
   const start=lowerBound(j*width+xs[i]),end=lowerBound(j*width+xs[i+1]);
   if(start===end)continue;
   if(start===ranges.at(-1))ranges[ranges.length-1]=end;
   else ranges.push(start,end);
  }
 }
 return ranges;
}

export type GridChange={include:boolean;rows:Rows};
export function selectionRow(j:number,base:boolean,changes:GridChange[],mask:Uint8Array){
 mask.fill(base?1:0);
 for(const change of changes){
  const xs=change.rows.get(j);
  if(xs)for(let i=0;i<xs.length;i+=2)mask.fill(change.include?1:0,xs[i],xs[i+1]);
 }
}

// Mirror the video's even-odd base mask and ordered region paint/erase operations.
export function selectionRows(scene:PhotoFilmScene){
 const base=gridRows(scene.rings.slice(0,scene.baseRings??scene.rings.length));
 const {regions}=photoOwnership(scene.photoEdits??[]);
 if(!regions.length)return base;
 const changes=[{rows:base,include:true}];
 const indices=new Set(base.keys());
 for(const edit of regions)for(const polygon of edit.geometry){
  const rows=gridRows(polygon),include=edit.destination===scene.subjectId;
  changes.push({rows,include});
  if(include)for(const j of rows.keys())indices.add(j);
 }
 const result:Rows=new Map(),mask=new Uint8Array(width);
 for(const j of indices){
  selectionRow(j,false,changes,mask);
  const xs:number[]=[];
  for(let x=mask.indexOf(1);x>=0;){
   const end=mask.indexOf(0,x);
   xs.push(x,end<0?width:end);
   if(end<0)break;
   x=mask.indexOf(1,end);
  }
  if(xs.length)result.set(j,xs);
 }
 return result;
}

// Distribute the leftover tenths to the largest remainders so the legend totals 100%.
export function areaPercentages<K extends string>(areas:Record<K,number>){
 const names=Object.keys(areas) as K[];
 const total=names.reduce((sum,k)=>sum+areas[k],0);
 const parts=names.sort((a,b)=>areas[b]-areas[a]).map(name=>{
  const value=areas[name]*1000/total,units=Math.floor(value);
  return {name,units,remainder:value-units};
 });
 const left=1000-parts.reduce((sum,p)=>sum+p.units,0);
 for(const p of [...parts].sort((a,b)=>b.remainder-a.remainder).slice(0,left))p.units++;
 return parts.map(({name,units})=>({name,percent:units/10}));
}

// Rows must arrive in order. Keep only the current band of 256x256 float tiles.
export function gridReader(file:FileHandle,channels=1){
 const cache=new Map<number,Float32Array>();
 let band=-1;
 return async function read(j:number,xs:number[],line:Float32Array){
  if(band!==Math.floor(j/tile)){cache.clear();band=Math.floor(j/tile);}
  for(let i=0;i<xs.length;i+=2){
   for(let x=xs[i];x<xs[i+1];){
    const col=Math.floor(x/tile);
    let values=cache.get(col);
    if(!values){
     values=new Float32Array(tile*tile*channels);
     const offset=(band*(width/tile)+col)*values.byteLength;
     const {bytesRead}=await file.read(values,0,values.byteLength,offset);
     if(bytesRead!==values.byteLength)throw Error('栅格数据不完整');
     cache.set(col,values);
    }
    const end=Math.min(xs[i+1],(col+1)*tile);
    const first=(j%tile)*tile+x%tile;
    line.set(values.subarray(first*channels,(first+end-x)*channels),x*channels);
    x=end;
   }
  }
 };
}
