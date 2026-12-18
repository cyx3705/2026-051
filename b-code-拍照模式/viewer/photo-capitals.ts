import {callTool} from '../../b-code-共享组件/contracts/tool-client.js';
import {photoTools} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/nomos-map.js';
import type {Bounds} from '../../../2026-052-NomosCore/b-code-图引擎/src/types.js';
import {DEG,lonLatToMercator} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {countryAt} from '../../b-code-共享组件/media/viewer/country-at.js';
import {coastalOwner,photoCapitals,type PhotoCity} from '../contracts/photo-capitals.js';
import {photoOwnership,type PhotoEdit} from '../contracts/country-photo.js';
import {photoMap,photoShapeBounds} from './photo-map.js';

export async function loadPhotoCities(map:NomosMap,date:string|null|undefined,signal:AbortSignal){
 const day=date?.length===4?date+'-01-01':date||'2000-01-01';
 const catalog=await callTool<PhotoCity[]>(photoTools.cities,{date:day},signal);
 const year=Number(day.slice(0,4));
 // Use the same packed coastlines as the visible map, including dated borders.
 if(catalog.some(c=>!c.owner)){
  const data=await map.renderer.countries();
  const lookup=(x:number,y:number)=>countryAt(data,year<2000,x,y);
  for(const c of catalog)if(!c.owner)c.owner=coastalOwner(c.x,c.y,lookup);
 }
 return {year,catalog};
}

type LoadedPhotoCities=Awaited<ReturnType<typeof loadPhotoCities>>;

const cityRank=(c:PhotoCity,id:string)=>c.capital?(c.owner===id?3:2):c.minor?0:1;
const cityPop=(c:PhotoCity)=>c.population??c.pop??0;

function betterSeat(candidate:PhotoCity,candIdx:number,current:PhotoCity|undefined,curIdx:number,id:string){
 if(!current)return true;
 const rc=cityRank(candidate,id),ro=cityRank(current,id);
 if(rc!==ro)return rc>ro;
 const pc=cityPop(candidate),po=cityPop(current);
 if(pc!==po)return pc>po;
 return candIdx<curIdx;
}

class CityGrid {
 private readonly side=128;
 private readonly west:number;
 private readonly south:number;
 private readonly cw:number;
 private readonly ch:number;
 private readonly cells:(number[]|undefined)[];
 constructor(private readonly catalog:readonly PhotoCity[]){
  let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
  for(const c of catalog){
   if(c.x<w)w=c.x;if(c.y<s)s=c.y;if(c.x>e)e=c.x;if(c.y>n)n=c.y;
  }
  this.west=Number.isFinite(w)?w:0;
  this.south=Number.isFinite(s)?s:0;
  this.cw=Math.max(1,(e-w)/this.side);
  this.ch=Math.max(1,(n-s)/this.side);
  this.cells=new Array(this.side*this.side);
  for(let i=0;i<catalog.length;i++){
   const c=catalog[i];
   const idx=this.row(c.y)*this.side+this.col(c.x);
   (this.cells[idx]??=[]).push(i);
  }
 }
 private col(x:number){return Math.max(0,Math.min(this.side-1,Math.floor((x-this.west)/this.cw)));}
 private row(y:number){return Math.max(0,Math.min(this.side-1,Math.floor((y-this.south)/this.ch)));}
 queryBox([west,south,east,north]:Bounds,out:Set<number>){
  const l=this.col(west),r=this.col(east),bo=this.row(south),t=this.row(north);
  for(let row=bo;row<=t;row++)for(let col=l;col<=r;col++){
   const cell=this.cells[row*this.side+col];
   if(!cell)continue;
   for(let i=0;i<cell.length;i++){
    const ci=cell[i],c=this.catalog[ci];
    if(c.x>=west&&c.x<=east&&c.y>=south&&c.y<=north)out.add(ci);
   }
  }
 }
}

interface TrackerState {
 grid:CityGrid;
 owners:string[];
 byOwner:Map<string,Set<number>>;
 byBaseOwner:Map<string,number[]>;
 seats:Map<string,{city:PhotoCity;idx:number}>;
 winnerIndices:Set<number>;
 lastEdits:readonly PhotoEdit[]|undefined;
 lastCountryOwners:ReadonlyMap<string,string>|undefined;
 lastRegions:{destination:string;bounds:Bounds;geometry:unknown}[];
 applied:boolean;
}

const trackers=new WeakMap<LoadedPhotoCities,TrackerState>();

function createTracker(data:LoadedPhotoCities):TrackerState{
 const {catalog}=data;
 const grid=new CityGrid(catalog);
 const owners=new Array<string>(catalog.length);
 const byOwner=new Map<string,Set<number>>();
 const byBaseOwner=new Map<string,number[]>();
 const seats=new Map<string,{city:PhotoCity;idx:number}>();
 for(let i=0;i<catalog.length;i++){
  const city=catalog[i],id=city.owner;
  owners[i]=id;
  if(!id)continue;
  let baseList=byBaseOwner.get(id);
  if(!baseList)byBaseOwner.set(id,baseList=[]);
  baseList.push(i);
  let set=byOwner.get(id);
  if(!set)byOwner.set(id,set=new Set());
  set.add(i);
  const old=seats.get(id);
  if(betterSeat(city,i,old?.city,old?.idx??Infinity,id))seats.set(id,{city,idx:i});
 }
 const winnerIndices=new Set<number>();
 for(const {idx} of seats.values())winnerIndices.add(idx);
 return {grid,owners,byOwner,byBaseOwner,seats,winnerIndices,
  lastEdits:undefined,lastCountryOwners:undefined,lastRegions:[],applied:false};
}

function buildRoster(catalog:readonly PhotoCity[],winnerIndices:ReadonlySet<number>){
 const capitals:PhotoCity[]=[],others:PhotoCity[]=[],promoted:PhotoCity[]=[];
 for(let i=0;i<catalog.length;i++){
  const city=catalog[i];
  if(winnerIndices.has(i)){
   if(city.minor)promoted.push(city);
   capitals.push({...city,capital:true,minor:false});
  }else if(!city.minor){
   others.push(city.capital?{...city,capital:false,provincial:false}:city);
  }
 }
 return {rows:[...capitals,...others],promoted};
}

export function applyPhotoCities(map:NomosMap,data:LoadedPhotoCities,
 edits?:readonly PhotoEdit[],subject?:string,capital?:{lon:number;lat:number}){
 const preferred=capital&&subject?{country:subject,...lonLatToMercator(capital.lon*DEG,capital.lat*DEG)}:undefined;
 if(preferred){
  const {rows,promoted}=photoCapitals(data.catalog,photoMap(edits)?.ownerAt,preferred);
  map.renderer.cities.setCityRoster(data.year,rows,promoted);
  return;
 }
 let tracker=trackers.get(data);
 if(!tracker){
  tracker=createTracker(data);
  trackers.set(data,tracker);
 }
 if(tracker.applied&&tracker.lastEdits===edits)return;
 const currentMap=photoMap(edits);
 const ownership=edits?.length?photoOwnership(edits):undefined;
 const nextCountryOwners=ownership?.countries;
 const nextRegions=ownership?ownership.regions.map(r=>({destination:r.destination,geometry:r.geometry,bounds:photoShapeBounds(r.geometry)})):[];

 const candidateCities=new Set<number>();
 // 1. Cities inside any added, removed, or re-assigned region edit bounding box.
 let prefix=0;
 while(prefix<tracker.lastRegions.length&&prefix<nextRegions.length&&
   tracker.lastRegions[prefix].geometry===nextRegions[prefix].geometry&&
   tracker.lastRegions[prefix].destination===nextRegions[prefix].destination)prefix++;
 for(let i=prefix;i<tracker.lastRegions.length;i++)tracker.grid.queryBox(tracker.lastRegions[i].bounds,candidateCities);
 for(let i=prefix;i<nextRegions.length;i++)tracker.grid.queryBox(nextRegions[i].bounds,candidateCities);

 // 2. Cities belonging to any country whose whole-country ownership changed.
 const prevCO=tracker.lastCountryOwners;
 const changedBaseOwners=new Set<string>();
 if(prevCO)for(const [k,v] of prevCO)if(nextCountryOwners?.get(k)!==v)changedBaseOwners.add(k);
 if(nextCountryOwners)for(const [k,v] of nextCountryOwners)if(prevCO?.get(k)!==v)changedBaseOwners.add(k);
 for(const baseId of changedBaseOwners){
  for(const ci of tracker.byBaseOwner.get(baseId)??[])candidateCities.add(ci);
 }

 const dirtyOwners=new Set<string>();
 const ownerAt=currentMap?.ownerAt;
 for(const ci of candidateCities){
  const city=data.catalog[ci];
  const oldOwner=tracker.owners[ci];
  const newOwner=ownerAt?ownerAt(city.x,city.y,city.owner):city.owner;
  if(oldOwner===newOwner)continue;
  tracker.owners[ci]=newOwner;
  if(oldOwner){
   tracker.byOwner.get(oldOwner)?.delete(ci);
   dirtyOwners.add(oldOwner);
  }
  if(newOwner){
   let set=tracker.byOwner.get(newOwner);
   if(!set)tracker.byOwner.set(newOwner,set=new Set());
   set.add(ci);
   dirtyOwners.add(newOwner);
  }
 }

 let winnersChanged=!tracker.applied;
 for(const id of dirtyOwners){
  const oldSeat=tracker.seats.get(id);
  const members=tracker.byOwner.get(id);
  let best:{city:PhotoCity;idx:number}|undefined;
  if(members?.size){
   for(const ci of members){
    const city=data.catalog[ci];
    if(betterSeat(city,ci,best?.city,best?.idx??Infinity,id))best={city,idx:ci};
   }
  }
  if(oldSeat?.idx!==best?.idx){
   if(oldSeat)tracker.winnerIndices.delete(oldSeat.idx);
   if(best){
    tracker.seats.set(id,best);
    tracker.winnerIndices.add(best.idx);
   }else{
    tracker.seats.delete(id);
   }
   winnersChanged=true;
  }
 }

 tracker.lastEdits=edits;
 tracker.lastCountryOwners=nextCountryOwners;
 tracker.lastRegions=nextRegions;
 tracker.applied=true;

 if(winnersChanged){
  const {rows,promoted}=buildRoster(data.catalog,tracker.winnerIndices);
  map.renderer.cities.setCityRoster(data.year,rows,promoted);
 }
}
