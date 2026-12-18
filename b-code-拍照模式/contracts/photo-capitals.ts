export type CityPoint={x:number;y:number};
export type PhotoCity=CityPoint & {
 name:string;owner:string;capital?:boolean;minor?:boolean;provincial?:boolean;
 population?:number;pop?:number;
};
export const photoCitiesPath='/country-photo/cities';

// Rank before viewport culling. Only the chosen towns move into the major layer.
export function photoCapitals(catalog:PhotoCity[],ownerAt?:(x:number,y:number,base:string)=>string,
 preferred?:CityPoint & {country:string}){
 const seats=new Map<string,PhotoCity>();
 const rank=(c:PhotoCity,id:string)=>c.capital?(c.owner===id?3:2):c.minor?0:1;
 const population=(c:PhotoCity)=>c.population??c.pop??0;
 let distance=Infinity,chosen:PhotoCity|undefined;
 for(const city of catalog){
  const id=ownerAt?.(city.x,city.y,city.owner)??city.owner;
  if(!id)continue;
  if(preferred&&id===preferred.country){
   const gap=Math.hypot(city.x-preferred.x,city.y-preferred.y);
   if(gap<distance){chosen=city;distance=gap;}
  }
  const old=seats.get(id);
  if(!old||rank(city,id)>rank(old,id)||
   (rank(city,id)===rank(old,id)&&population(city)>population(old)))seats.set(id,city);
 }
 if(preferred){
  if(!chosen||distance>15000*Math.cosh(preferred.y/6378137))throw Error('指定首都附近没有境内城市，请核对首都坐标');
  seats.set(preferred.country,chosen);
 }
 const winners=new Set(seats.values());
 const capitals:PhotoCity[]=[],others:PhotoCity[]=[],promoted:PhotoCity[]=[];
 for(const city of catalog){
  if(winners.has(city)){
   if(city.minor)promoted.push(city);
   capitals.push({...city,capital:true,minor:false});
  }else if(!city.minor){
   others.push(city.capital?{...city,capital:false,provincial:false}:city);
  }
 }
 return {rows:[...capitals,...others],promoted,seats};
}

// Coastline simplification can leave a port just offshore. Never assign a
// point shared by competing shorelines or move the city's actual coordinates.
export function coastalOwner(x:number,y:number,lookup:(x:number,y:number)=>string|undefined){
 const scale=Math.cosh(y/6378137);
 let owner='';
 for(const radius of [100,250,500,1000,2000]){
  for(let i=0;i<32;i++){
   const angle=i*Math.PI/16;
   const id=lookup(x+Math.cos(angle)*radius*scale,y+Math.sin(angle)*radius*scale);
   if(!id)continue;
   if(owner&&owner!==id)return '';
   owner=id;
  }
 }
 return owner;
}
