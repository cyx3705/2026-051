import {randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {rounds,roundLabel,type FilmScript,type Round} from '../contracts/film-script.js';
import {EXPORTS,ROOT} from '../src/paths.js';
import {generateFilmCovers} from './film-cover.js';

export const ethnicMapCredit='GeoEPR 2023 · Vogt et al. · https://icr.ethz.ch/data/epr/geoepr/beta.html · HEG 2020 · Müller-Crepon & Girardin · https://icr.ethz.ch/data/heg/ · simplified and rasterized · CC BY-NC-SA 4.0 https://creativecommons.org/licenses/by-nc-sa/4.0/';
const library=join(ROOT,'z-单国介绍');
const safeName=(name:string)=>name.replace(/[^\p{L}\p{N}_·-]+/gu,'_').slice(0,48)||'国家';
type PackageDraft=Pick<import('../contracts/photo-video.js').CountryProfile,'cityStats'|'nationalArea'|'nationalPopulation'|'nationalGdp'> & {
 name:string;script:FilmScript;notes?:Partial<Record<Round,string>>;setting?:string;gdpSource?:string;
};
export function filmPath(output:string,root=library){
 if(/^country-[A-Z]{3}-[a-f0-9-]{36}\.mp4$/.test(output))return join(EXPORTS,output);
 if(!/^([\p{L}\p{N}_·-]{1,48})-\d{8}-\d{6}-[0-9a-f]{12}\/\1-成片\.mp4$/u.test(output))return;
 return join(root,output);
}

export async function packageFilm(draft:PackageDraft,dir:string,music:{file:string;start:number;track:string},
 scene:unknown,signal:AbortSignal,encode:(stage:string,filename:string)=>Promise<void>,root=library){
 const title=safeName(draft.name);
 const stamp=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai',hour12:false}).replace(/[-:]/g,'').replace(' ','-');
 const folder=title+'-'+stamp+'-'+randomUUID().slice(-12);
 const filename=title+'-成片.mp4',output=folder+'/'+filename;
 if(!filmPath(output,root))throw Error('成片路径无效');
 await mkdir(root,{recursive:true});
 const stage=await mkdtemp(join(root,'.render-'));
 try{
  const refs=join(stage,'参考图');
  await mkdir(refs);
  const text=[draft.name+'  '+draft.script.nativeName,draft.setting??'', '配乐  '+music.track+'  起点 '+music.start+' 秒'];
  for(const [i,key] of rounds.entries()){
   signal.throwIfAborted();
   const label=(i+1)+'-'+roundLabel(key);
   await copyFile(join(dir,key+'.jpg'),join(refs,label+'.jpg'));
   text.push('',label,...draft.script.lines[key]??[]);
   if(key!=='complete')for(const m of draft.script.markers?.[key]??[])text.push(m.name+'  '+m.detail+'  ('+m.lon+', '+m.lat+')');
   if(key==='cities'&&draft.cityStats?.worldCount){
    const {year,worldCount,top}=draft.cityStats;
    text.push(`${year} 年连续城区人口世界排名估算（全球 ${worldCount} 个城区，至少 5 万人）`,
     ...top.slice(0,3).map(city=>`${city.name}  约 ${Math.round(city.population)} 人  世界第 ${city.worldRank} 名`));
   }
   if(key==='terrain'&&draft.nationalArea){
    const a=draft.nationalArea;
    text.push(`最终选区面积约 ${Math.round(a.areaKm2)} 平方公里，按地图网格球面面积估算，排名 ${a.rank}/${a.sample}。面积最接近${a.comparison.name}。`);
   }
   if(key==='population'&&draft.nationalPopulation){
    const p=draft.nationalPopulation;
    text.push(`${p.year} 年人口场估算，全国总人口约 ${Math.round(p.population)} 人，排名 ${p.rank}/${p.sample}，与${p.comparison.name}最接近。`,
     `按最终选区面积 ${p.areaKm2.toFixed(2)} 平方公里计算，人口密度约为每平方公里 ${Number(p.density.toPrecision(4))} 人，排名 ${p.densityRank}/${p.sample}。`);
   }
   if(key==='economy'&&draft.nationalGdp){
    const g=draft.nationalGdp;
    text.push(`${g.year} 年名义 GDP 约 ${Math.round(g.usd)} 美元，估算排名 ${g.rank}/${g.sample}。人口场积分约 ${Math.round(g.population)} 人，人均 GDP 约 ${Math.round(g.perCapitaUsd)} 美元，估算排名 ${g.perCapitaRank}/${g.perCapitaSample}。`,
     `总量最接近${g.comparison.name}，约为其 ${(100*g.usd/g.comparison.usd).toFixed(1)}%。`,
     '世界银行 WDI 现价美元与人口覆盖检查，按经济场分摊，以 GHS-POP 人口场积分计算人均。https://data.worldbank.org/indicator/NY.GDP.MKTP.CD');
    if(draft.gdpSource&&draft.gdpSource!==draft.notes?.economy)text.push('GDP 补录依据  '+draft.gdpSource);
   }
   if(key==='diplomacy'&&draft.script.diplomacy){
    const {basis,metric,year,source,ratings}=draft.script.diplomacy;
    text.push('各国对本国的评价  '+[basis,metric,year,source].filter(Boolean).join('  '),
     ...ratings.map(r=>r.iso+'  '+r.name+'  '+r.score));
   }
   if(key==='ethnicity'&&draft.script.ethnicity){
    const {basis,source,year,reason,groups}=draft.script.ethnicity;
    text.push('民族统计  '+[basis,year,source,reason].filter(Boolean).join('  '),...groups.map(g=>g.name+'  '+g.percent.toFixed(2)+'%'));
    if(draft.script.ethnicity.censusScope)text.push('普查小区分布图  U.S. Census Bureau 2020 · https://maps.geo.census.gov/ddmv/map.html');
    text.push('民族分布底图  '+ethnicMapCredit);
   }
   if(draft.notes?.[key])text.push('底稿  '+draft.notes[key]);
  }
  const ext=extname(music.track).toLowerCase();
  const audio='配乐'+(/^\.(mp3|m4a|ogg|wav|flac|aac|opus)$/.test(ext)?ext:'.audio');
  await copyFile(music.file,join(stage,audio));
  await writeFile(join(stage,'文案.txt'),text.join('\r\n'));
  await writeFile(join(stage,'draft.json'),JSON.stringify({...draft,output,audio},null,2));
  await writeFile(join(stage,'scene.json'),JSON.stringify(scene));
  await generateFilmCovers(stage,signal);
  await encode(stage,filename);
  signal.throwIfAborted();
  await rename(stage,join(root,folder));
  return output;
 }catch(error){
  await rm(stage,{recursive:true,force:true});
  throw error;
 }
}
