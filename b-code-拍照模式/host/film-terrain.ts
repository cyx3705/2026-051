import {open,readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {type FileHandle} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import catalog from './area-peers.json' with {type:'json'};
import type {NationalArea,TerrainKind} from '../contracts/photo-video.js';
import {width,height,rad,step,radius,gridReader,gridAreaKm2,areaPercentages,type Rows} from './film-grid.js';

// The area uses the complete selection, even where elevation samples are missing.
export function rankArea(rows:Rows,ownSubjectId?:string):NationalArea|undefined{
 if(catalog.width!==width)throw Error('面积参照表与网格精度不一致，请重新生成参照表');
 const areaKm2=gridAreaKm2(rows);
 if(!(areaKm2>0&&Number.isFinite(areaKm2)))return;
 const peers=catalog.peers.filter(p=>p.subjectId!==ownSubjectId);
 const closest=peers.reduce((a,b)=>Math.abs(a.areaKm2-areaKm2)<=Math.abs(b.areaKm2-areaKm2)?a:b);
 return {areaKm2,rank:1+peers.filter(p=>p.areaKm2>areaKm2).length,sample:peers.length+1,
  comparison:{iso:closest.iso,name:closest.name,areaKm2:closest.areaKm2}};
}

// A descriptive classification for the film, not a national landform inventory.
export function terrainKind(elevation:number,relief:number):TerrainKind{
 if(relief>=300)return '山地';
 if(relief>=100)return '丘陵';
 return elevation>=500?'高原':'平原';
}

// Local range in a ~10 km square. Retain only the rows in this latitude window.
const halfSpan=Math.round(5000/(step*rad*radius));
export async function measureTerrain(file:FileHandle,rows:Rows,signal:AbortSignal){
 const read=gridReader(file);
 const areas={平原:0,丘陵:0,山地:0,高原:0};
 const indices=[...rows.keys()].sort((a,b)=>a-b);
 const window=new Map<number,Float32Array>();
 let next=0,cells=0,covered=0,total=0;
 for(const j of indices){
  signal.throwIfAborted();
  for(const k of window.keys())if(k<j-halfSpan)window.delete(k);
  while(next<indices.length&&indices[next]<=j+halfSpan){
   const k=indices[next++],line=new Float32Array(width).fill(NaN);
   await read(k,rows.get(k)!,line);
   window.set(k,line);
  }
  const weight=Math.cos((90-(j+.5)*step)*rad);
  const span=Math.round(5000/(step*rad*radius*weight));
  const center=window.get(j)!,lines=[...window.values()],xs=rows.get(j)!;
  for(let i=0;i<xs.length;i+=2)for(let x=xs[i];x<xs[i+1];x++){
   total+=weight;
   const elevation=center[x];
   if(!Number.isFinite(elevation))continue;
   covered+=weight;
   cells++;
   let low=elevation,high=elevation;
   // The global grid has a power-of-two width. Wrap longitude across the date line.
   for(const line of lines)for(let u=x-span;u<=x+span;u++){
    const v=line[u&(width-1)];
    if(v<low)low=v;
    if(v>high)high=v;
   }
   areas[terrainKind(elevation,high-low)]+=weight;
  }
 }
 if(cells<9||covered<total*.95)throw Error('境内高度场有效样本不足');
 return areaPercentages(areas);
}

export async function terrainShares(rows:Rows,signal:AbortSignal){
 const dir=join(DATA,'高度场');
 const meta=JSON.parse(await readFile(join(dir,'field.json'),'utf8'));
 if(meta.id!=='height'||meta.sampleSpacing!==step||meta.encoding!=='f32-le'||meta.units?.[0]!=='m')throw Error('不支持的高度场');
 const file=await open(join(dir,'tiles.bin'),'r');
 try{
  if((await file.stat()).size!==width*height*4)throw Error('高度场尺寸不符');
  return await measureTerrain(file,rows,signal);
 }finally{await file.close();}
}
