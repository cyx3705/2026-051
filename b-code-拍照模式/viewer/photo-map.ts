import {photoOwnership,type PhotoEdit,type PhotoPolygons} from '../contracts/country-photo.js';
import type {Bounds,TerritoryOverrideMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/types.js';
import {SettlementIndex} from '../../../2026-052-NomosCore/b-code-图引擎/src/settlement-index.js';
const maps=new WeakMap<readonly PhotoEdit[],TerritoryOverrideMap>();
const shapes=new WeakMap<PhotoPolygons,{rings:PhotoPolygons[number];bounds:Bounds;index:SettlementIndex}>();

function photoShape(geometry:PhotoPolygons){
 const cached=shapes.get(geometry);
 if(cached)return cached;
 const rings=geometry.flat();
 const bounds:Bounds=[Infinity,Infinity,-Infinity,-Infinity];
 const index=new SettlementIndex(['inside']);
 for(const ring of rings){
  index.addRing('inside',ring);
  for(const [x,y] of ring){
   bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
   bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
  }
 }
 const shape={rings,bounds,index};
 shapes.set(geometry,shape);
 return shape;
}

export function photoMap(edits?:readonly PhotoEdit[],ownerNames?:Record<string,string>):TerritoryOverrideMap|undefined{
 if(!edits?.length)return;
 const cached=maps.get(edits);
 if(cached){
  if(!ownerNames||cached.ownerNames===ownerNames)return cached;
  const named={...cached,ownerNames};
  maps.set(edits,named);
  return named;
 }
 const indexes:SettlementIndex[]=[];
 const {countries:countryOwners,regions}=photoOwnership(edits);
 const countries=regions.map(({destination:id,geometry})=>{
  const {rings,bounds,index}=photoShape(geometry);
  indexes.push(index);
  return {id,rings,bounds};
 });
 const baseOwner=(id:string)=>countryOwners.get(id)??id;
 const map:TerritoryOverrideMap={
  countries,countryOwners,ownerNames,ownerIds:[...new Set([...countries.map(c=>c.id),...countryOwners.values()])],affectedIds:new Set(),
  boundaries:[],provinceBorders:[],
  ownerAt(x,y,fallback=''){
   for(let i=countries.length-1;i>=0;i--){
    const [west,south,east,north]=countries[i].bounds;
    if(x<west||x>east||y<south||y>north)continue;
    if(indexes[i].ownerAt(x,y,''))return countries[i].id;
   }
   return baseOwner(fallback);
  },

 };
 maps.set(edits,map);
 return map;
}
