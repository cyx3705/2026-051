import {createHash} from 'node:crypto';
import {readCompiledAsset,readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {join} from 'node:path';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import type {CityStats,PhotoFilmScene} from '../contracts/photo-video.js';
import {photoOwnership} from '../contracts/country-photo.js';
import catalog from './area-peers.json' with {type:'json'};
import gdpTable from './gdp-2025.json' with {type:'json'};
import urban from './urban-owners.json' with {type:'json'};
import {selectionRows,gridRows,sparseRanges,step,width,height,type Rows} from './film-grid.js';

type Anchor=[cell:number,name:string,lon:number,lat:number,labelWeight:number];
type UrbanField={year:number;cells:Uint32Array;counts:Float32Array;names:Anchor[]};
type OwnerInfo={owners:Uint16Array;perCapita:Float64Array};

const peerBySubject=new Map(catalog.peers.map(p=>[p.subjectId,p]));
const gdpAnchors:Record<string,number>=gdpTable.anchors;
function subjectPerCapitaUsd(subjectId:string){
 const peer=peerBySubject.get(subjectId);
 const usd=peer?gdpAnchors[peer.iso]:undefined;
 return usd&&usd>0&&peer&&peer.population>0?usd/peer.population:0;
}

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

// 0 means outside the map. Reserve 1 for the exact selection, including any
// newly painted corridor. Keep each cell's base per-capita GDP alongside its owner.
export function urbanOwners(scene:PhotoFilmScene,cells:Uint32Array,base:Record<string,number[]>){
 const out=new Uint16Array(cells.length),keys=new Map<string,number>();
 const {countries,regions}=photoOwnership(scene.photoEdits??[]);
 const cellPerCapita=new Float64Array(cells.length);
 function paint(id:string,ranges:number[],baseId?:string){
  if(!keys.has(id))keys.set(id,keys.size+2);
  const owner=id===scene.subjectId?0:keys.get(id)!;
  const rate=baseId?subjectPerCapitaUsd(baseId):0;
  for(let i=0;i<ranges.length;i+=2){
   out.fill(owner,ranges[i],ranges[i+1]);
   if(rate>0)cellPerCapita.fill(rate,ranges[i],ranges[i+1]);
  }
 }
 for(const [id,ranges] of Object.entries(base))paint(countries.get(id)??id,ranges,id);
 for(const edit of regions)for(const polygon of edit.geometry)paint(edit.destination,sparseRanges(cells,gridRows(polygon)));
 return {owners:out,perCapita:cellPerCapita};
}

// A single traversal gives both the domestic list and the full global sample.
// Adjacent cells must share their final owner, including across the date line.
export function rankCities(rows:Rows,{year,cells,counts,names}:UrbanField,world?:Uint16Array|OwnerInfo,ownPerCapita?:Float64Array):CityStats|undefined{
 const baseOwners=world instanceof Uint16Array?world:world?.owners;
 const cellRates=ownPerCapita??(world instanceof Uint16Array?undefined:world?.perCapita);
 const owners=baseOwners?.slice()??new Uint16Array(cells.length);
 const remaining=new Map<number,number>(),anchors=new Map<number,number>();
 for(let i=0;i<cells.length;i++){
  if(contains(rows,cells[i]))owners[i]=1;
  if(!owners[i])continue;
  if(!Number.isFinite(counts[i])||counts[i]<0)throw Error('城区人口无效');
  remaining.set(cells[i],i);
 }
 names.forEach(([cell,,lon,lat],i)=>{
  const index=remaining.get(cell);
  if(index!==undefined&&owners[index]===1&&!anchors.has(cell)&&contains(rows,Math.floor((90-lat)/step)*width+Math.floor((lon+180)/step)))anchors.set(cell,i);
 });
 const clusters:CityStats['top']=[],worldSamples:{population:number;gdpUsd?:number}[]=[];
 const queue:number[]=[];
 function visit(cell:number,owner:number){
  const index=remaining.get(cell);
  if(index!==undefined&&owners[index]===owner){
   remaining.delete(cell);
   queue.push(index);
  }
 }
 for(const [first,start] of remaining){
  const owner=owners[start];
  let population=0,gdpUsd=0,peak=first,peakCount=counts[start];
  const labels:number[]=[];
  visit(first,owner);
  while(queue.length){
   const index=queue.pop()!,cell=cells[index],x=cell%width;
   population+=counts[index];
   if(cellRates)gdpUsd+=counts[index]*cellRates[index];
   if(owner===1){
    if(counts[index]>peakCount){peakCount=counts[index];peak=cell;}
    const label=anchors.get(cell);
    if(label!==undefined)labels.push(label);
   }
   visit(cell-width,owner);visit(cell+width,owner);
   visit(x===0?cell+width-1:cell-1,owner);
   visit(x===width-1?cell-width+1:cell+1,owner);
  }
  if(population<50000)continue;
  const itemGdp=gdpUsd>0?gdpUsd:undefined;
  worldSamples.push({population,gdpUsd:itemGdp});
  if(owner!==1)continue;
  labels.sort((a,b)=>a-b);
  const point=names[labels[0]];
  const lon=point?.[2]??((peak%width+.5)*step-180),lat=point?.[3]??(90-(Math.floor(peak/width)+.5)*step);
  // Identify polycentric areas by two prominent places. Legacy map weights
  // only select the label, independently of the 2025 ranking.
  const second=labels.slice(1).map(i=>names[i]).find(([,name,x,y,weight])=>
   name!==point[1]&&weight>=Math.max(250000,point[4]*.2)&&Math.hypot((x-lon)*Math.cos(lat*Math.PI/180),y-lat)>.08);
  const name=point?point[1]+(second?'－'+second[1]:''):'未命名城区';
  clusters.push({name,lon,lat,population,...(itemGdp!==undefined?{gdpUsd:itemGdp}:{})});
 }
 if(!clusters.length)return;
 const byGdp=clusters.every(c=>c.gdpUsd!==undefined);
 clusters.sort((a,b)=>(byGdp?(b.gdpUsd!-a.gdpUsd!):0)||(b.population-a.population)||a.lon-b.lon||a.lat-b.lat);
 const top=clusters.slice(0,8);
 if(!baseOwners)return {year,metric:byGdp?'gdp':'population',top};
 const eligible=byGdp?worldSamples.filter(s=>s.gdpUsd!==undefined):worldSamples;
 for(const city of top.slice(0,3)){
  city.worldRank=1+eligible.filter(s=>byGdp?s.gdpUsd!>city.gdpUsd!:s.population>city.population).length;
 }
 return {year,metric:byGdp?'gdp':'population',top,worldCount:eligible.length};
}

export function preserveCityNames(stats:CityStats,previous?:CityStats){
 if(previous?.year!==stats.year)return stats;
 for(const city of stats.top){
  const old=previous.top.find(c=>c.lon===city.lon&&c.lat===city.lat&&c.population===city.population);
  if(old?.name)city.name=old.name;
 }
 return stats;
}

export async function cityStats(scene:PhotoFilmScene,signal:AbortSignal,previous?:CityStats){
 const prefix=join(DATA,'城市场','urban-2025');
 const [meta,raw]=await Promise.all([readFile(prefix+'.json',{encoding:'utf8',signal}),readFile(prefix+'.bin',{signal})]);
 const info=JSON.parse(meta);
 if(info.year!==2025||info.width!==width||info.height!==height||!Number.isSafeInteger(info.count)||info.count<=0||
   info.count*4!==raw.length||!Array.isArray(info.names)||createHash('sha256').update(raw).digest('hex')!==info.sha256)throw Error('城市场格式或校验值不符');
 const cells=new Uint32Array(raw.buffer,raw.byteOffset,info.count);
 const residents=await readCompiledAsset(DATA,'urban-residents-v1',
  ['城市场/urban-2025.bin','人口密度场/tiles.bin','人口密度场/field.json'],'residents.bin',signal);
 if(residents.length!==raw.length)throw Error('城区居民数缓存长度不符，请运行 NomosData buildDisplayTiles');
 const counts=new Float32Array(residents.buffer,residents.byteOffset,info.count);
 const world=urban.sha256===info.sha256?urbanOwners(scene,cells,urban.owners):undefined;
 const stats=rankCities(selectionRows(scene),{year:info.year,cells,counts,names:info.names},world);
 if(stats)return preserveCityNames(stats,previous);
}
