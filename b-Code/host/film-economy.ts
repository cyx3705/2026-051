import {open,readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {type FileHandle} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA,NOMOS_RENDER_URL} from '../src/paths.js';
import {photoOwnership,type PhotoEdit} from '../contracts/country-photo.js';
import {width,height,step,rad,column,row,gridRows,gridReader,selectionRow,type Rows,type GridChange} from './film-grid.js';

type Country={id:string;name:string;bounds:number[]};
export type EconomyShare={iso:string;name:string;share:number|null;whole:boolean};
type Change=GridChange&{bounds:number[]};

export async function openEconomyField(signal:AbortSignal){
 const dir=join(DATA,'经济场');
 const meta=JSON.parse(await readFile(join(dir,'field.json'),{encoding:'utf8',signal}));
 if(meta.id!=='economy'||meta.sampleSpacing!==step||meta.encoding!=='f32-le'||meta.channels?.join()!=='economy')throw Error('不支持的经济场');
 const file=await open(join(dir,'tiles.bin'),'r');
 try{
  if((await file.stat()).size!==width*height*4)throw Error('经济场尺寸不符');
  return file;
 }catch(error){await file.close();throw error;}
}

// Read at most one band of native 256x256 f32 tiles at a time.
export async function integrate(file:FileHandle,rows:Rows,base:boolean,changes:Change[],signal:AbortSignal){
 const mask=new Uint8Array(width);
 const read=gridReader(file),line=new Float32Array(width);
 let total=0,part=0,inCells=0,outCells=0,missing=false;
 for(const j of [...rows.keys()].sort((a,b)=>a-b)){
  signal.throwIfAborted();
  selectionRow(j,base,changes,mask);
  // cos(latitude) is proportional to the exact spherical area of a cell in this grid.
  const weight=Math.cos((90-(j+.5)*step)*rad);
  const xs=rows.get(j)!;
  await read(j,xs,line);
  for(let i=0;i<xs.length;i+=2){
   for(let x=xs[i];x<xs[i+1];x++){
    const v=line[x];
    if(mask[x])inCells++;else outCells++;
    if(!Number.isFinite(v)||v<0){missing=true;continue;}
    total+=v*weight;
    if(mask[x])part+=v*weight;
   }
  }
 }
 if(!inCells)return;
 return {whole:!outCells,share:!outCells?1:!missing&&total>0&&part>0?part/total:null};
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
   file??=await openEconomyField(signal);
   const portion=await integrate(file,rows,base,relevant,signal);
   if(portion)result.push({iso,name,...portion});
  }
 }finally{await file?.close();}
 return result;
}
