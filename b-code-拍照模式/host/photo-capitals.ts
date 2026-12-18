import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {join} from 'node:path';
import {HistoricalCityStore} from '../../../2026-052-NomosCore/b-code-图引擎/server/historical-cities.js';
import {DEG,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {DATA,NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';
import {countryAt} from '../../b-code-共享组件/media/viewer/country-at.js';
import {readHistoricalPhotoSnapshot} from './country-photo.js';
import {parsePhotoDate} from '../contracts/country-photo.js';
import type {PhotoCity} from '../contracts/photo-capitals.js';

const root=join(DATA,'城市场');
const history=new HistoricalCityStore(root);
// The regular minor-city endpoint samples a viewport. Read the complete NMCT
// catalogue so an off-screen town can remain the seat at every zoom.
export function readTowns(bytes:Buffer){
 if(bytes.length<12||bytes.toString('ascii',0,4)!=='NMCT'||bytes.readUInt32LE(4)!==1)throw Error('小城数据格式不符');
 const count=bytes.readUInt32LE(8),towns=[];
 for(let off=12;towns.length<count;){
  if(off+14>bytes.length||off+14+bytes[off+13]>bytes.length)throw Error('小城数据不完整');
  const lon=bytes.readFloatLE(off),lat=bytes.readFloatLE(off+4);
  const pop=bytes.readUInt32LE(off+8),length=bytes[off+13];
  const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
  towns.push({x:+x.toFixed(2),y:+y.toFixed(2),name:bytes.toString('utf8',off+14,off+14+length),pop,minor:true});
  off+=14+length;
 }
 return towns;
}

async function load(date:string){
 const year=Number(date.slice(0,4)),signal=AbortSignal.timeout(90000);
 const [{data},response]=await Promise.all([readHistoricalPhotoSnapshot(NOMOS_RENDER_URL,date,signal),
  fetch(NOMOS_RENDER_URL+'/_engine/cities/history?year='+year,{signal})]);
 if(!response.ok)throw Error('城市场读取失败');
 const {cities,minorCount}=await response.json();
 const towns=!minorCount?[]:year===2000?readTowns(await readFile(join(root,'minor-cities.bin'),{signal})):
  history.getYearSnapshot(year).minor.map(({x,y,name,pop,zhName})=>({x,y,name,pop,zhName,minor:true}));
 const catalog:PhotoCity[]=[...cities,...towns];
 for(const city of catalog)city.owner=countryAt(data,year<2000,city.x,city.y)??'';
 return catalog;
}
const cache=new Map<string,Promise<PhotoCity[]>>();
export function photoCityCatalog(date:string){
 if(date!=='2000-01-01')parsePhotoDate(date);
 let request=cache.get(date);
 if(!request){
  if(cache.size>=2)cache.delete(cache.keys().next().value);
  request=load(date).catch(e=>{if(cache.get(date)===request)cache.delete(date);throw e;});
  cache.set(date,request);
 }
 return request;
}
