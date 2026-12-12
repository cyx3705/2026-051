import {open,readFile,type FileHandle} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA,NOMOS_RENDER_URL} from '../src/paths.js';
import {photoOwnership,type PhotoEdit,type PhotoPoint} from '../contracts/country-photo.js';

const width=32768,height=width/2,tile=256,step=360/width,radius=6378137;
const rad=Math.PI/180;
const column=(x:number)=>(x/radius/rad+180)/step;
const row=(y:number)=>(90-Math.atan(Math.sinh(y/radius))/rad)/step;
const mercatorY=(j:number)=>radius*Math.asinh(Math.tan((90-(j+.5)*step)*rad));
const center=(v:number)=>Math.ceil(v-.5);
type Rows=Map<number,number[]>;
type Country={id:string;name:string;bounds:number[]};
export type EconomyShare={iso:string;name:string;share:number|null;whole:boolean};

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

type Change={include:boolean;rows:Rows;bounds:number[]};
function selectionRow(j:number,base:boolean,changes:Change[],mask:Uint8Array){
 mask.fill(base?1:0);
 for(const change of changes){
  const xs=change.rows.get(j);
  if(xs)for(let i=0;i<xs.length;i+=2)mask.fill(change.include?1:0,xs[i],xs[i+1]);
 }
}

// Read at most one band of native 256x256 f32 tiles at a time.
export async function integrate(file:FileHandle,rows:Rows,base:boolean,changes:Change[],signal:AbortSignal){
 const mask=new Uint8Array(width);
 const cache=new Map<number,Float32Array>();
 let total=0,part=0,inCells=0,outCells=0,band=-1;
 for(const j of [...rows.keys()].sort((a,b)=>a-b)){
  signal.throwIfAborted();
  if(band!==Math.floor(j/tile)){cache.clear();band=Math.floor(j/tile);}
  selectionRow(j,base,changes,mask);
  // cos(latitude) is proportional to the exact spherical area of a cell in this grid.
  const weight=Math.cos((90-(j+.5)*step)*rad);
  const xs=rows.get(j)!;
  for(let i=0;i<xs.length;i+=2){
   for(let x=xs[i];x<xs[i+1];){
    const col=Math.floor(x/tile);
    let values=cache.get(col);
    if(!values){
     values=new Float32Array(tile*tile);
     const offset=(band*(width/tile)+col)*values.byteLength;
     const {bytesRead}=await file.read(values,0,values.byteLength,offset);
     if(bytesRead!==values.byteLength)throw Error('经济场数据不完整');
     cache.set(col,values);
    }
    const end=Math.min(xs[i+1],(col+1)*tile);
    for(;x<end;x++){
     const v=values[(j%tile)*tile+x%tile];
     if(mask[x])inCells++;else outCells++;
     if(!Number.isFinite(v))continue;
     total+=v*weight;
     if(mask[x])part+=v*weight;
    }
   }
  }
 }
 if(!inCells)return;
 return {whole:!outCells,share:!outCells?1:total>0&&part>0?part/total:null};
}

async function get(path:string,signal:AbortSignal){
 const response=await fetch(NOMOS_RENDER_URL+path,{signal});
 if(!response.ok)throw Error('无法读取经济场归属范围');
 return response.json();
}

export async function economyShares(country:string,edits:PhotoEdit[],signal:AbortSignal){
 const {countries,regions}=photoOwnership(edits);
 const changes:Change[]=[];
 for(const edit of regions){
  for(const polygon of edit.geometry){
   const rows=gridRows(polygon);
   if(!rows.size)continue;
   let left=width,right=0,top=height,bottom=0;
   for(const [j,xs] of rows){
    left=Math.min(left,xs[0]);right=Math.max(right,xs[xs.length-1]);
    top=Math.min(top,j);bottom=Math.max(bottom,j);
   }
   if(left>=right)continue;
   changes.push({include:edit.destination===country,rows,bounds:[left,top,right,bottom]});
  }
 }
 const {countryCodes}=await get('/_engine/regions/codes',signal);
 const {items,nextCursor}=await get('/api/map/features?kind=country&bounds=-20037508.34,-20037508.34,20037508.34,20037508.34&limit=500',signal);
 if(nextCursor)throw Error('国家目录不完整');
 const result:EconomyShare[]=[];
 let file:FileHandle|undefined;
 try{
  for(const {id:iso,name,bounds:[w,s,e,n]} of items as Country[]){
   const id=countryCodes[iso];
   if(!id)throw Error('国家目录缺少 '+iso);
   const base=(countries.get(id)??id)===country;
   const relevant=changes.filter(({bounds:[l,t,r,b]})=>{
    return column(w)<=r&&column(e)>=l&&row(n)<=b+1&&row(s)>=t;
   });
   if(!relevant.some(change=>change.include!==base)){
    if(base)result.push({iso,name,whole:true,share:1});
    continue;
   }
   const {rings}=await get('/_engine/regions/footprint/'+iso,signal);
   const rows=gridRows(rings);
   // An envelope can include distant islands. Avoid reading an entire country
   // when no grid centre actually changes ownership.
   const mask=new Uint8Array(width);
   let changed=false;
   for(const [j,xs] of rows){
    if(!relevant.some(c=>c.rows.has(j)))continue;
    selectionRow(j,base,relevant,mask);
    for(let i=0;i<xs.length;i+=2){
     if(mask.subarray(xs[i],xs[i+1]).includes(base?0:1)){changed=true;break;}
    }
    if(changed)break;
   }
   if(!changed){
    if(base)result.push({iso,name,whole:true,share:1});
    continue;
   }
   if(!file){
    const dir=join(DATA,'经济场');
    const meta=JSON.parse(await readFile(join(dir,'field.json'),'utf8'));
    if(meta.id!=='economy'||meta.sampleSpacing!==step||meta.encoding!=='f32-le')throw Error('不支持的经济场');
    file=await open(join(dir,'tiles.bin'),'r');
    if((await file.stat()).size!==width*height*4)throw Error('经济场尺寸不符');
   }
   const portion=await integrate(file,rows,base,relevant,signal);
   if(portion)result.push({iso,name,...portion});
  }
 }finally{await file?.close();}
 return result;
}
