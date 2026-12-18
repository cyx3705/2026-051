export const seaLimitKm=300;
export interface Neighbor {
 id:string;iso:string;name:string;kind:'land'|'sea';km:number;lon:number;lat:number;
}
export interface DiplomacyMap {
 neighbors:Neighbor[];
 // Map internal render ids to their canonical codes. Never score the subject itself.
 countries:{id:string;iso:string;name:string}[];
}
export const sources=['government','survey','thirdCountry','fiction','unavailable'] as const;
export type Rating={iso:string;name:string;score:number};
export interface Diplomacy {
 basis:typeof sources[number];year?:number;metric:string;source?:string;
 ratings:Rating[];
}
export function diplomaticBars(chart:Diplomacy){
 const ordered=chart.ratings.slice().sort((a,b)=>b.score-a.score||a.iso.localeCompare(b.iso));
 const friendly=ordered.filter(r=>r.score>0).slice(0,4);
 const unfriendly=ordered.filter(r=>r.score<0).sort((a,b)=>a.score-b.score||a.iso.localeCompare(b.iso)).slice(0,4);
 return {friendly,unfriendly};
}
export function relationColor(score:number):number[]{
 const neutral=[238,218,148],end=score<0?[200,26,46]:[7,147,79];
 return neutral.map((v,i)=>Math.round(v+(end[i]-v)*Math.sqrt(Math.abs(score)/100)));
}
export function diplomaticPalette(map:DiplomacyMap,subject:string,chart?:Diplomacy){
 const scores=new Map(chart?.ratings.map(r=>[r.iso,r.score]));
 const neighbors=new Map(map.neighbors.map(n=>[n.id,n.iso]));
 const palette:Record<string,{rgb:number[];alpha:number}>=Object.create(null);
 for(const {id} of map.countries){
  const iso=neighbors.get(id),score=iso&&scores.get(iso);
  palette[id]=score!==undefined?{rgb:relationColor(score),alpha:.94}:
   iso?{rgb:[172,177,178],alpha:.84}:{rgb:[200,204,204],alpha:.94};
 }
 palette[subject]={rgb:[87,154,210],alpha:.94};
 return palette;
}
export function parseDiplomacy(input:any,map:DiplomacyMap,edited:boolean,notes:string):Diplomacy{
 const {basis,metric,ratings,year,source}=input??{};
 if(!sources.includes(basis)||edited!==(basis==='fiction'))throw Error(edited?'架空国家外交用 fiction':'现实国家须注明外交数据来源类型');
 if(!notes?.trim()||(!edited&&!/https?:\/\/[^\s/]+\.[^\s/]+/i.test(notes)))throw Error('外交轮 notes 需记录推演或现实依据链接');
 if(typeof metric!=='string'||!metric.trim()||/[\r\n]/.test(metric)||Array.from(metric).length>16)throw Error('外交指标名称须为 1 至 16 字');
 if(!Array.isArray(ratings)||(basis==='unavailable'?ratings.length:!ratings.length))throw Error('无可比数据用 unavailable 和空数组，其他口径须提供 ratings');
 if(!edited&&basis!=='unavailable'){
  if(!Number.isInteger(year)||year<1900||year>new Date().getFullYear())throw Error('请核对外交数据年份');
  if(typeof source!=='string'||source.length>1200||!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(source)||!URL.canParse(source))throw Error('请提供原始调查或政府资料链接');
 }
 const names=new Map(map.countries.map(c=>[c.iso,c.name]));
 const seen=new Set<string>();
 const rows=ratings.map((r:any)=>{
  const {iso,score}=r??{};
  if(!names.has(iso)||seen.has(iso))throw Error('外交榜国家代码无效、重复或已并入本国 '+iso);
  if(!Number.isFinite(score)||Math.abs(score)>100)throw Error('外交评分须在 -100 至 100 之间');
  seen.add(iso);
  return {iso,name:names.get(iso)!,score};
 });
 if(edited&&map.neighbors.some(n=>!seen.has(n.iso)))throw Error('架空推演请覆盖所有周边国家');
 if(edited&&names.size>=8&&(rows.filter(r=>r.score>0).length<4||rows.filter(r=>r.score<0).length<4))
  throw Error('架空全球榜请提供至少四个友好及四个不友好国家');
 return {basis,metric:metric.trim(),ratings:rows,...(!edited&&basis!=='unavailable'?{year,source}:{})};
}
