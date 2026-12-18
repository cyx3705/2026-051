import {photoOwnership,type PhotoEdit,type PhotoPolygons} from '../contracts/country-photo.js';
import type {Bounds,TerritoryOverrideMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/types.js';
import {SettlementIndex} from '../../../2026-052-NomosCore/b-code-图引擎/src/settlement-index.js';
const maps=new WeakMap<readonly PhotoEdit[],TerritoryOverrideMap>();
const shapes=new WeakMap<PhotoPolygons,{rings:PhotoPolygons[number];bounds:Bounds;index:SettlementIndex}>();

export function photoShapeBounds(geometry:PhotoPolygons):Bounds{
 return photoShape(geometry).bounds;
}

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

// Lightweight 2D grid for O(1) point-in-edit ownership queries regardless of edit count.
class EditPointGrid {
 private readonly side:number;
 private readonly west:number;
 private readonly south:number;
 private readonly cw:number;
 private readonly ch:number;
 private readonly cells:(number[]|undefined)[];
 private readonly wide:number[]=[];
 constructor(private readonly boxes:readonly Bounds[]){
  let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
  for(const b of boxes){
   if(b[0]<w)w=b[0];if(b[1]<s)s=b[1];if(b[2]>e)e=b[2];if(b[3]>n)n=b[3];
  }
  this.side=Math.max(1,Math.min(64,Math.ceil(Math.sqrt(boxes.length/4))));
  this.west=Number.isFinite(w)?w:0;
  this.south=Number.isFinite(s)?s:0;
  this.cw=Math.max(1,(e-w)/this.side);
  this.ch=Math.max(1,(n-s)/this.side);
  this.cells=new Array(this.side*this.side);
  for(let i=boxes.length-1;i>=0;i--){
   const b=boxes[i];
   const l=this.col(b[0]),r=this.col(b[2]),bo=this.row(b[1]),t=this.row(b[3]);
   if((r-l+1)*(t-bo+1)>32){this.wide.push(i);continue;}
   for(let row=bo;row<=t;row++)for(let col=l;col<=r;col++){
    const idx=row*this.side+col;
    (this.cells[idx]??=[]).push(i);
   }
  }
 }
 private col(x:number){return Math.max(0,Math.min(this.side-1,Math.floor((x-this.west)/this.cw)));}
 private row(y:number){return Math.max(0,Math.min(this.side-1,Math.floor((y-this.south)/this.ch)));}
 // Both wide and cell arrays are stored in descending paint order; merge them cleanly.
 queryDescending(x:number,y:number,visit:(index:number)=>boolean):boolean{
  const cell=this.cells[this.row(y)*this.side+this.col(x)];
  if(!this.wide.length){
   if(!cell)return false;
   for(let i=0;i<cell.length;i++)if(visit(cell[i]))return true;
   return false;
  }
  if(!cell){
   for(let i=0;i<this.wide.length;i++)if(visit(this.wide[i]))return true;
   return false;
  }
  let wi=0,ci=0;
  while(wi<this.wide.length||ci<cell.length){
   const wv=wi<this.wide.length?this.wide[wi]:-1;
   const cv=ci<cell.length?cell[ci]:-1;
   if(wv>=cv){if(visit(wv))return true;wi++;}
   else{if(visit(cv))return true;ci++;}
  }
  return false;
 }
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
 const boxes:Bounds[]=[];
 const {countries:countryOwners,regions}=photoOwnership(edits);
 const countries=regions.map(({destination:id,geometry})=>{
  const {rings,bounds,index}=photoShape(geometry);
  indexes.push(index);
  boxes.push(bounds);
  return {id,rings,bounds};
 });
 const grid=countries.length>4?new EditPointGrid(boxes):undefined;
 const baseOwner=(id:string)=>countryOwners.get(id)??id;
 const map:TerritoryOverrideMap={
  countries,countryOwners,ownerNames,ownerIds:[...new Set([...countries.map(c=>c.id),...countryOwners.values()])],affectedIds:new Set(),
  boundaries:[],provinceBorders:[],
  ownerAt(x,y,fallback=''){
   if(grid){
    let hit='';
    grid.queryDescending(x,y,i=>{
     const [west,south,east,north]=boxes[i];
     if(x<west||x>east||y<south||y>north)return false;
     if(indexes[i].ownerAt(x,y,'')){hit=countries[i].id;return true;}
     return false;
    });
    if(hit)return hit;
    return baseOwner(fallback);
   }
   for(let i=countries.length-1;i>=0;i--){
    const [west,south,east,north]=boxes[i];
    if(x<west||x>east||y<south||y>north)continue;
    if(indexes[i].ownerAt(x,y,''))return countries[i].id;
   }
   return baseOwner(fallback);
  },

 };
 maps.set(edits,map);
 return map;
}
