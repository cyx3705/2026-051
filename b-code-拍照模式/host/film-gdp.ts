import data from './gdp-2025.json' with {type:'json'};
import type {NationalGdp} from '../contracts/photo-video.js';
import type {EconomyShare} from './film-economy.js';

export const gdpYear=data.year;
const anchors:Record<string,number>=data.anchors;
const peers=Object.entries(data.peers).map(([iso,entry])=>({iso,...entry}));

// Shares already include all additions and removals. Never scale population by a GDP fraction.
export function fieldGdp(parts:EconomyShare[]){
 if(!parts?.length)return;
 let value=0;
 const used=new Set<string>();
 for(const {iso,share} of parts){
  if(used.has(iso)||!Object.hasOwn(anchors,iso)||!Number.isFinite(share)||!(share>0&&share<=1))return;
  used.add(iso);
  value+=anchors[iso]*share;
 }
 return value;
}

export function rankGdp(usd:number,population:number,ownIso?:string,basis:NationalGdp['basis']='field'):NationalGdp{
 if(!(population>0&&Number.isFinite(population)))throw Error('缺少有效的 2025 年选区人口密度场积分');
 if(!(usd>0&&Number.isFinite(usd)))throw Error('缺少有效的 2025 年名义 GDP（美元）');
 const perCapitaUsd=usd/population;
 const others=peers.filter(row=>row.iso!==ownIso);
 const people=others.filter(row=>row.population>0);
 const {iso,name,usd:otherUsd}=others.reduce((a,b)=>Math.abs(a.usd-usd)<=Math.abs(b.usd-usd)?a:b);
 return {year:gdpYear,usd,population,perCapitaUsd,basis,
  rank:1+others.filter(row=>row.usd>usd).length,
  perCapitaRank:1+people.filter(row=>row.usd/row.population>perCapitaUsd).length,
  sample:others.length+1,perCapitaSample:people.length+1,comparison:{iso,name,usd:otherUsd}};
}

export function verifiedGdp(value:unknown,note:string|undefined){
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||!note?.includes(String(gdpYear))||!/https?:\/\/[^\s/]+\.[^\s/]+/i.test(note))
  throw Error('补录 gdpUsd 须为正数，经济轮 notes 需记录 2025 年名义美元依据、链接和折算过程');
 return value;
}
