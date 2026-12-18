import {createHash} from 'node:crypto';
import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {join} from 'node:path';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import type {LandscapeKind,PhotoFilmScene} from '../contracts/photo-video.js';
import {selectionRows,areaPercentages,step,rad,type Rows} from './film-grid.js';

// Sentinel-2 2024 land cover. The rendered landscape field blends class values,
// so count the original categorical pixels listed in its source manifest.
const classes:Record<number,LandscapeKind>={
 1:'水域',2:'林地',4:'湿生植被',5:'农田',7:'建设用地',8:'裸地',9:'冰雪',11:'草灌地',
};
const side=2048,block=128,across=side/block;
export function decodeLandscape(data:Buffer){
 // Only the uncompressed, tiled, single-band TIFF layout of this data package.
 if(data.readUInt32LE(0)!==0x002a4949)throw Error('景观源图格式不符');
 const start=data.readUInt32LE(4),count=data.readUInt16LE(start);
 const tags=new Map<number,number>();
 for(let i=0;i<count;i++){
  const at=start+2+i*12;
  tags.set(data.readUInt16LE(at),at);
 }
 function field(tag:number,n=1){
  const at=tags.get(tag);
  if(!at||data.readUInt32LE(at+4)!==n)throw Error('景观源图缺少字段 '+tag);
  const type=data.readUInt16LE(at+2);
  if(type!==3&&type!==4)throw Error('景观源图字段类型不符');
  const offset=n===1?at+8:data.readUInt32LE(at+8);
  return (i=0)=>type===3?data.readUInt16LE(offset+i*2):data.readUInt32LE(offset+i*4);
 }
 for(const [tag,value] of [[256,side],[257,side],[258,8],[259,1],[277,1],[322,block],[323,block]]){
  if(field(tag)()!==value)throw Error('景观源图网格或编码不符');
 }
 const offsets=field(324,across*across),sizes=field(325,across*across);
 const pixels=new Uint8Array(side*side);
 for(let i=0;i<across*across;i++){
  const offset=offsets(i),size=sizes(i);
  if(!offset&&!size)continue; // Sparse blocks have no observations.
  if(!offset||size!==block*block||offset+size>data.length)throw Error('景观源图分块不完整');
  const first=Math.floor(i/across)*block*side+(i%across)*block;
  for(let y=0;y<block;y++){
   const from=offset+y*block;
   pixels.set(data.subarray(from,from+block),first+y*side);
  }
 }
 return pixels;
}

export async function measureLandscape(rows:Rows,load:(row:number,col:number)=>Promise<Uint8Array>,signal:AbortSignal){
 const areas:Record<LandscapeKind,number>={水域:0,林地:0,湿生植被:0,农田:0,建设用地:0,裸地:0,冰雪:0,草灌地:0};
 const cache=new Map<number,Uint8Array>();
 let band=-1,cells=0,covered=0,total=0;
 for(const j of [...rows.keys()].sort((a,b)=>a-b)){
  signal.throwIfAborted();
  if(band!==Math.floor(j/side)){cache.clear();band=Math.floor(j/side);}
  const xs=rows.get(j)!,weight=Math.cos((90-(j+.5)*step)*rad);
  for(let i=0;i<xs.length;i+=2){
   for(let x=xs[i];x<xs[i+1];){
    const col=Math.floor(x/side),end=Math.min(xs[i+1],(col+1)*side);
    let pixels=cache.get(col);
    if(!pixels){
     pixels=await load(band,col);
     cache.set(col,pixels);
    }
    total+=(end-x)*weight;
    for(let k=(j%side)*side+x%side;x<end;x++,k++){
     const kind=classes[pixels[k]];
     if(!kind)continue; // 0, clouds (10) and unknown classes are not land cover.
     areas[kind]+=weight;
     covered+=weight;
     cells++;
    }
   }
  }
 }
 if(cells<9||covered<total*.95)throw Error('境内景观分类有效样本不足');
 return areaPercentages(areas).filter(item=>item.percent>0);
}

export async function landscapeShares(scene:PhotoFilmScene,signal:AbortSignal){
 const meta=JSON.parse(await readFile(join(DATA,'景观场','field.json'),'utf8'));
 if(meta.id!=='landscape'||meta.sampleSpacing!==step)throw Error('景观网格不符');
 const sources=new Map<string,string>(meta.sources.map(({file,sha256})=>[file,sha256]));
 return measureLandscape(selectionRows(scene),async(row,col)=>{
  const file=`源数据/Sentinel-2/2024/sentinel2-global-2024-32768-${row}-${col}.tif`;
  const hash=sources.get(file);
  if(!hash)throw Error('景观清单缺少对应源图');
  const data=await readFile(join(DATA,file),{signal});
  if(createHash('sha256').update(data).digest('hex')!==hash)throw Error('景观源图校验失败');
  return decodeLandscape(data);
 },signal);
}
