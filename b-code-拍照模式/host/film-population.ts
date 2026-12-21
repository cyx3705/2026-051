import {open,readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {createHash} from 'node:crypto';
import {type FileHandle} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import {photoOwnership} from '../contracts/country-photo.js';
import type {DivisionStats,DivisionTotal,EconomyRanking,NationalPopulation,PhotoFilmScene} from '../contracts/photo-video.js';
import catalog from './area-peers.json' with {type:'json'};
import {openEconomyField} from './film-economy.js';
import {selectionRows,gridReader,densityCells,gridPopulation,width,height,step,tile,cellAreaKm2,type Rows} from './film-grid.js';

type Unit=Pick<DivisionTotal,'id'|'iso'|'name'>;
type Catalog=(Unit|null)[];

export const populationYear=catalog.year;
export function rankPopulation(population:number,areaKm2:number,ownSubjectId?:string):NationalPopulation|undefined{
 if(!(population>0&&areaKm2>0&&Number.isFinite(population)&&Number.isFinite(areaKm2)))return;
 if(catalog.width!==width)throw Error('人口参照表与网格精度不一致，请重新生成参照表');
 const peers=catalog.peers.filter(p=>p.subjectId!==ownSubjectId&&p.population>0&&p.areaKm2>0);
 const density=population/areaKm2;
 const closest=peers.reduce((a,b)=>Math.abs(a.population-population)<=Math.abs(b.population-population)?a:b);
 return {year:populationYear,population,areaKm2,density,sample:peers.length+1,
  rank:1+peers.filter(p=>p.population>population).length,
  densityRank:1+peers.filter(p=>p.population/p.areaKm2>density).length,
  comparison:{iso:closest.iso,name:closest.name,population:closest.population}};
}

// Percentages use the entire selection, including cells without a known ADM1.
// The per-capita index is relative to the national average (100), never money.
function rankEconomy(sums:Map<number,DivisionTotal>,values:Float64Array,total:number,population:number):EconomyRanking|undefined{
 if(!(total>0))return;
 let assigned=0;
 const ranked=Array.from(sums,([index,unit])=>{
  const integral=values[index];
  assigned+=integral;
  const percent=integral/total*100;
  const perCapitaIndex=unit.population>0?percent*population/unit.population:undefined;
  return {...unit,percent,perCapitaIndex};
 });
 if(assigned/total<.95)return;
 ranked.sort((a,b)=>b.percent-a.percent||a.id.localeCompare(b.id));
 const highestPerCapita=ranked.filter(r=>r.perCapitaIndex!==undefined)
  .sort((a,b)=>b.perCapitaIndex!-a.perCapitaIndex!)[0];
 return {top:ranked.slice(0,8),weakest:ranked[ranked.length-1],highestPerCapita,
  coverage:Math.min(1,assigned/total),count:ranked.length};
}

// Both source densities use the same spherical area.
export async function integrateDivisions(file:FileHandle,rows:Rows,units:Catalog,year:number,signal:AbortSignal,baseIsos?:Set<string>,additions?:Rows,economyFile?:FileHandle):Promise<DivisionStats>{
 const read=gridReader(file,2),line=new Float32Array(2*width);
 let readEconomy=economyFile&&gridReader(economyFile),national=0;
 const residents=new Float64Array(width),economicTotals=new Float64Array(width);
 const economyLine=new Float32Array(width),values=new Float64Array(units.length);
 const sums=new Map<number,DivisionTotal>();
 const base=units.map(unit=>unit&&(!baseIsos||baseIsos.has(unit.iso)));
 const added=new Uint8Array(width);
 let area=0,mapped=0,population=0,assigned=0;
 for(const j of [...rows.keys()].sort((a,b)=>a-b)){
  signal.throwIfAborted();
  const xs=rows.get(j)!;
  const extra=additions?.get(j);
  if(extra){
   added.fill(0);
   for(let i=0;i<extra.length;i+=2)added.fill(1,extra[i],extra[i+1]);
  }
  await read(j,xs,line);
  if(readEconomy)try{
   await readEconomy(j,xs,economyLine);
  }catch(error){
   signal.throwIfAborted();
   console.warn('省级经济场读取失败',error);
   readEconomy=undefined;
  }
  const cellArea=cellAreaKm2(j);
  densityCells(line,xs,cellArea,residents,2);
  if(readEconomy)densityCells(economyLine,xs,cellArea,economicTotals);
  for(let i=0;i<xs.length;i+=2){
   area+=(xs[i+1]-xs[i])*cellArea;
   for(let x=xs[i];x<xs[i+1];x++){
    const people=residents[x],index=line[2*x+1];
    if(!Number.isInteger(index)||index<0||index>=units.length)throw Error('一级区划索引损坏');
    const value=economicTotals[x];
    const validEconomy=Boolean(readEconomy)&&Number.isFinite(value)&&value>=0;
    if(validEconomy)national+=value;
    if(!Number.isFinite(people)||people<0)continue;
    population+=people;
    const unit=units[index];
    if(!unit||(!base[index]&&!(extra&&added[x])))continue;
    if(!unit.name||!unit.id||!unit.iso)throw Error('一级区划名称或编号缺失');
    let sum=sums.get(index);
    if(!sum){sum={...unit,population:0,areaKm2:0};sums.set(index,sum);}
    sum.population+=people;
    sum.areaKm2+=cellArea;
    if(validEconomy)values[index]+=value;
    mapped+=cellArea;assigned+=people;
   }
  }
 }
 if(!assigned||!area||mapped/area<.95||assigned/population<.95)throw Error('人口或区划覆盖不足');
 const totals=[...sums.values()];
 // Include sparsely populated and uninhabited units, independently of the population cut.
 const areaTop=totals.sort((a,b)=>b.areaKm2-a.areaKm2||a.id.localeCompare(b.id)).slice(0,8);
 const top=totals.filter(p=>p.population>0).sort((a,b)=>b.population-a.population||a.id.localeCompare(b.id)).slice(0,8);
 const economy=readEconomy?rankEconomy(sums,values,national,population):undefined;
 return {year,population,top,areaTop,largest:areaTop[0],areaCoverage:Math.min(1,mapped/area),populationCoverage:Math.min(1,assigned/population),economy};
}

// Tiny selections can have a valid population sum without enough ADM1 coverage for bars.
export async function selectedPopulation(scene:PhotoFilmScene,year:number,signal:AbortSignal){
 const dir=join(DATA,'人口密度场');
 const meta=JSON.parse(await readFile(join(dir,'field.json'),{encoding:'utf8',signal}));
 if(meta.year!==year||meta.sampleSpacing!==step||meta.channels?.join()!=='populationDensity,admin1'||meta.units?.[0]!=='people/km^2'||meta.encoding!=='f32-le')throw Error('人口密度场年份或格式不符');
 const file=await open(join(dir,'tiles.bin'),'r');
 try{
  return await gridPopulation(file,selectionRows(scene),signal);
 }finally{await file.close();}
}

export async function divisionStats(scene:PhotoFilmScene,country:string,signal:AbortSignal){
 const dir=join(DATA,'人口密度场');
 const meta=JSON.parse(await readFile(join(dir,'field.json'),{encoding:'utf8',signal}));
 if(meta.id!=='populationDensity'||meta.channels?.join()!=='populationDensity,admin1'||meta.units?.[0]!=='people/km^2'||meta.encoding!=='f32-le'||
    meta.width!==width||meta.height!==height||meta.tile!==tile||meta.sampleSpacing!==step||
    !Number.isInteger(meta.year))throw Error('人口密度场格式不符');
 const {admin1}=JSON.parse(await readFile(join(DATA,'省份归属场','points.json'),{encoding:'utf8',signal}));
 if(admin1?.year!==meta.year||!Array.isArray(admin1.units)||admin1.units[0]!==null||
    admin1.tiles!==createHash('sha256').update(JSON.stringify(meta.sha256)).digest('hex'))
  throw Error('省份归属场名称与人口密度网格不匹配');
 const file=await open(join(dir,'tiles.bin'),'r');
 let economyFile:FileHandle|undefined;
 try{
  if((await file.stat()).size!==width*height*8)throw Error('人口密度场尺寸不符');
  // The country outline and administrative polygons can differ along shared
  // borders. Edited selections intentionally span more than one source country.
  const isos=scene.baseIsos??(!scene.photoEdits?.length&&/^[A-Z]{3}$/.test(country)?[country]:undefined);
  const bases=isos?.length?new Set(isos):undefined;
  const additions=bases&&photoOwnership(scene.photoEdits??[]).regions.some(r=>r.destination===scene.subjectId)
   ?selectionRows({...scene,baseRings:0}):undefined;
  try{economyFile=await openEconomyField(signal);}
  catch(error){signal.throwIfAborted();console.warn('省级经济场不可用',error);}
  return await integrateDivisions(file,selectionRows(scene),admin1.units,meta.year,signal,bases,additions,economyFile);
 }finally{await Promise.all([file.close(),economyFile?.close()]);}
}
