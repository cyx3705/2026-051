import {colorEthnicChart,selectContext} from '../contracts/photo-video.js';
import {photoOwnership,type PhotoPoint} from '../contracts/country-photo.js';
import type {ContextRecord,EthnicRegion,EthnicChart,EthnicGroup,PhotoFilmScene} from '../contracts/photo-video.js';
import {settlementName} from '../../../2026-052-NomosCore/b-code-图引擎/src/settlement-names.js';
import {selectionRows,gridRows,step,rad,radius} from './film-grid.js';

interface Table {
 area:string;year:number;url:string;series:string;total?:number;
 groups?:{name:string;people:number}[];
}
export type Supplement={basis:'government'|'undivided';year:number;source:string;reason:string;groups?:{name:string;people:number}[];total?:number};
export const usCensusArea=(country:string)=>['USA','XAK','XHI','PRI'].includes(country);
type UsSection=Omit<Supplement,'groups'> & {scope:string;tracts:number;total:number;groups:{name:string;people:number;color:string;lon?:number;lat?:number}[]};
export function censusChart(row:UsSection):EthnicChart{
 if(!row||row.year!==2020||row.basis!=='government'||new URL(row.source).hostname!=='mtgis-server.geo.census.gov'||
    !row.scope||!row.tracts||!row.total||row.groups.length!==8||row.groups.reduce((s,g)=>s+g.people,0)!==row.total)
  throw Error('美国普查空间数据缺失或合计不符，请更新 DATA-024');
 return {basis:'government',year:row.year,source:row.source,reason:row.reason,censusScope:row.scope,
  groups:row.groups.map(({name,people,color,lon,lat})=>({name,percent:100*people/row.total,color,lon,lat}))};
}
type Field={usCensus?:{sections:Record<string,UsSection>};id:string;version:number;supplements?:Record<string,Supplement>;tables:Record<string,Table>;regions:EthnicRegion[];context?:ContextRecord[]};
export type EthnicTable=ReturnType<typeof summarize>;
export function summarize(table?:Table){
 if(!table?.groups||!table.total)return table;
 const groups=table.groups.slice(0,7);
 if(table.groups.length>7)groups.push({name:'其余合计',people:table.groups.slice(7).reduce((s,g)=>s+g.people,0)});
 if(groups.reduce((s,g)=>s+g.people,0)!==table.total)throw Error('民族人口数据合计不符');
 return {...table,groups};
}
const mercator=([lon,lat]:PhotoPoint):PhotoPoint=>[lon*rad*radius,Math.asinh(Math.tan(lat*rad))*radius];
function inside(scene:PhotoFilmScene,lon:number,lat:number){
 const [x,y]=mercator([lon,lat]);
 function contains(rings:PhotoPoint[][]){
  let included=false;
  for(const ring of rings){
   let a=ring[ring.length-1];
   for(const b of ring){
    if((a[1]>y)!==(b[1]>y)&&x<a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]))included=!included;
    a=b;
   }
  }
  return included;
 }
 let result=contains(scene.rings.slice(0,scene.baseRings??scene.rings.length));
 for(const edit of photoOwnership(scene.photoEdits??[]).regions){
  if(edit.geometry.some(contains))result=edit.destination===scene.subjectId;
 }
 return result;
}

// Unrelated edits in another part of the world do not make the subject fictional.
export function editedSubject(scene:PhotoFilmScene){
 const {countries,regions}=photoOwnership(scene.photoEdits??[]);
 if(scene.subjectId?.startsWith('photo-')||[...countries].some(([from,to])=>from!==to&&to===scene.subjectId))return true;
 if(!regions.length)return false;
 if(regions.some(r=>r.destination===scene.subjectId))return true;
 const original=gridRows(scene.rings.slice(0,scene.baseRings??scene.rings.length));
 const final=selectionRows(scene);
 for(const [j,xs] of original){
  const after=final.get(j)??[];
  // Compare covered cells, since touching rings can share an endpoint.
  const count=(ends:number[])=>ends.reduce((n,x,i)=>n+(i%2?x:-x),0);
  if(count(after)!==count(xs))return true;
 }
 return false;
}

// Intersect regional areas with the final selection on the native field grid.
// This is only a spatial index. Neither cells nor polygon area determine population.
export function selectRegions(scene:PhotoFilmScene,regions:EthnicRegion[]){
 const selection=selectionRows(scene);
 const out:EthnicRegion[]=[];
 const added=photoOwnership(scene.photoEdits??[]).regions.some(e=>e.destination===scene.subjectId);
 for(const region of regions){
  // Reject slivers where two independent survey coastlines or borders disagree.
  // Transfers below country level have no ISO code, so retain spatial matches.
  if(region.iso&&!added&&scene.baseIsos?.length&&!scene.baseIsos.includes(region.iso))continue;
  let widest=0,lon=0,lat=0;
  const parts=region.parts.filter(part=>{
   let overlaps=false;
   for(const [j,xs] of gridRows(part.rings.map(r=>r.map(mercator)))){
    const ys=selection.get(j);
    if(!ys)continue;
    for(let a=0,b=0;a<xs.length&&b<ys.length;){
     const start=Math.max(xs[a],ys[b]),end=Math.min(xs[a+1],ys[b+1]);
     if(end>start)overlaps=true;
     if(end-start>widest){
      widest=end-start;
      lon=(start+end)*step/2-180;lat=90-(j+.5)*step;
     }
     if(xs[a+1]<ys[b+1])a+=2;else b+=2;
    }
   }
   return overlaps;
  });
  if(parts.length){
   if(inside(scene,region.lon,region.lat)){lon=region.lon;lat=region.lat;}
   out.push({...region,parts,lon,lat});
  }
 }
 return out;
}

export function contextLabels(scene:PhotoFilmScene,context:ContextRecord[]){
 return selectContext(context,(lon,lat)=>inside(scene,lon,lat));
}

export async function prepareEthnicity(scene:PhotoFilmScene,country:string,origin:string,signal:AbortSignal){
 const r=await fetch(origin+'/_engine/fields/ethnicity/field.json',{signal});
 if(!r.ok)throw Error('民族场读取失败，请检查 DATA-021 和内核版本');
 const field=await r.json() as Field;
 if(field.id!=='ethnicity'||field.version!==1)throw Error('民族场版本不匹配');
 delete scene.usCensus;
 delete scene.ethnicContext;
 if(usCensusArea(country)&&!editedSubject(scene)){
  const section=field.usCensus?.sections[country];
  if(!section)throw Error('请安装美国人口普查局 DATA-024 普查小区空间数据');
  scene.usCensus=censusChart(section);
  scene.ethnicRegions=[];
  return {table:undefined,supplement:section};
 }
 scene.ethnicRegions=selectRegions(scene,field.regions).map(r=>({...r,name:settlementName(r)}));
 scene.ethnicContext=contextLabels(scene,field.context??[]);
 return {table:summarize(field.tables[country]),supplement:field.supplements?.[country]};
}

function officialUrl(value:unknown){
 if(typeof value==='string'&&value.length<=1200)try{
  const u=new URL(value);
  if(['https:','http:'].includes(u.protocol)&&u.hostname.includes('.')&&!u.username&&!u.password)return value;
 }catch{}
 throw Error('请填写政府官方统计原文链接 source');
}
export function ethnicChart(input:unknown,edited:boolean,table:EthnicTable,scene:PhotoFilmScene,supplement?:Supplement):EthnicChart{
 if(!edited&&scene.usCensus){
  if(input!==undefined&&(!input||typeof input!=='object'||Object.keys(input).some(k=>k!=='basis')||(input as EthnicChart).basis!=='government'))
   throw Error('美国普查小区图表自动生成，请省略 ethnicity，不能手填类别、占比或区域');
  return scene.usCensus;
 }
 const value=input as EthnicChart;
 if(!value||!['un','government','undivided','fiction'].includes(value.basis))throw Error('请填写民族图表 ethnicity 和依据 basis');
 const {basis}=value;
 if(edited!==(basis==='fiction'))throw Error('架空国家使用 fiction，现实国家只接受联合国或政府官方依据');
 const result:EthnicChart={basis,groups:[]};
 const official=supplement?.basis===basis&&(!value.source||value.source===supplement.source)?supplement:undefined;
 if(basis==='un'){
  if(!table?.total||!table.groups)throw Error('联合国分项不可用，须用官方数据补齐');
  result.year=table.year;result.source=table.url;
 }else if(!edited){
  result.source=officialUrl(official?.source??value.source);
  const {year,reason}=official??value;
  if(!year||!Number.isInteger(year)||year<1900||year>new Date().getFullYear()||typeof reason!=='string'||!reason.trim()||reason.length>500)
   throw Error('政府补缺或未细分需给出年份 year 和原因 reason');
  result.year=year;result.reason=reason.trim();
  if(basis==='undivided'){
   if(value.groups!==undefined)throw Error('未细分时省略 groups，不得虚构民族');
   result.groups=[{name:'全国人口',percent:100}];
   return result;
  }
 }
 const groups=value.groups;
 if(official?.groups&&(!Array.isArray(groups)||groups.length!==official.groups.length||
   official.groups.some((g,i)=>g.name!==groups[i]?.name)||!official.total))throw Error('政府补表人数已核实，请按原表顺序提供名称与位置');
 if(!Array.isArray(groups)||groups.length<1||groups.length>8||basis==='un'&&groups.length!==table!.groups!.length)
  throw Error('民族占比须为 1 至 8 项，联合国项数及顺序须一致');
 const names=new Set<string>(),ids=new Set<number>();
 let sum=0;
 for(const [i,g] of groups.entries()){
  const name=typeof g?.name==='string'?g.name.trim():'';
  if(!name||Array.from(name).length>14||names.has(name)||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name))throw Error('民族名无效或重复');
  names.add(name);
  if((basis==='un'||official)&&g.percent!==undefined)throw Error('占比由原表人数计算，不得手填');
  const percent=basis==='un'?100*table!.groups![i].people/table!.total!:
   official?.groups?100*official.groups[i].people/official.total!:g.percent;
  if(!Number.isFinite(percent)||percent<=0||percent>100)throw Error('请核实各民族百分比');
  sum+=percent;
  const group:EthnicGroup={name,percent};
  if(g.regionIds!==undefined){
   if(!Array.isArray(g.regionIds))throw Error('聚居区编号须为列表');
   for(const id of g.regionIds){
    if(ids.has(id)||!scene.ethnicRegions?.some(a=>a.id===id))throw Error('聚居区重复或不在当前选区');
    ids.add(id);
   }
   group.regionIds=g.regionIds;
  }
  const {lon,lat}=g;
  if(lon!==undefined||lat!==undefined){
   if(typeof lon!=='number'||typeof lat!=='number'||!(Math.abs(lon)<=180&&Math.abs(lat)<=85)||!inside(scene,lon,lat))
    throw Error(name+' 的代表点须在最终选区内');
   group.lon=lon;group.lat=lat;
  }else if(!g.regionIds?.length&&!/^(其他|其它|其余|未说明|未申报|不详|未知|未填|未回答|未分类|未声明)/.test(name))throw Error(name+' 请提供区域编号或境内代表点');
  result.groups.push(group);
 }
 if(Math.abs(sum-100)>1e-6)throw Error('民族占比必须合计 100%');
 if(!result.groups.some(g=>g.lon!==undefined||g.regionIds?.length))throw Error('缺少民族地图标注');
 result.groups.sort((a,b)=>b.percent-a.percent);
 return colorEthnicChart(result,scene);
}
