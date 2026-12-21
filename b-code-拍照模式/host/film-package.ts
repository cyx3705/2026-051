import {copyFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {rounds,roundLabel,type FilmScript,type Round} from '../contracts/film-script.js';
import {normalizeVideoTitle,videoKindPrefixes,withKindPrefix,type VideoForm} from '../../b-code-共享组件/media/contracts/video-form.js';
import {replaceVideoFolder,writeVideoForm} from '../../b-code-共享组件/media/host/video-folder.js';
import {EXPORTS,ROOT} from '../../b-code-共享组件/media/host/paths.js';
import {generateFilmCovers} from './film-cover.js';

export const ethnicMapCredit='GeoEPR 2023 · Vogt et al. · https://icr.ethz.ch/data/epr/geoepr/beta.html · HEG 2020 · Müller-Crepon & Girardin · https://icr.ethz.ch/data/heg/ · simplified and rasterized · CC BY-NC-SA 4.0 https://creativecommons.org/licenses/by-nc-sa/4.0/';
const library=join(ROOT,'z-视频');
type PackageDraft=Pick<import('../contracts/photo-video.js').CountryProfile,'cityStats'|'nationalArea'|'nationalPopulation'|'nationalGdp'|'maxFlow'> & {
 name:string;edited?:boolean;script:FilmScript;notes?:Partial<Record<Round,string>>;setting?:string;gdpSource?:string;
};

function trackDisplay(track:string){
 const base=track.split(/[\\/]/).pop()?.replace(/\.[^.]+$/,'')??'';
 return base.replace(/^[^-]+-/,'')||base;
}

export function countryVideoInfo(draft:PackageDraft,music:{track:string},hasFlow=Boolean(draft.maxFlow)):VideoForm{
 const edited=Boolean(draft.edited);
 const native=draft.script.nativeName?.trim();
 const baseName=native&&native!==draft.name?`${draft.name}（${native}）`:draft.name;
 const title=Array.from(videoKindPrefixes['country-intro']+baseName).length<=80
  ?withKindPrefix('country-intro',baseName,'国家')
  :withKindPrefix('country-intro',draft.name,'国家');
 const intro=(draft.script.lines.complete??[]).join('').trim();
 const settingNote=edited&&draft.setting?draft.setting.replace(/\s+/g,' ').trim():'';
 const summary=settingNote&&settingNote!==intro?Array.from(settingNote).slice(0,220).join('')+(Array.from(settingNote).length>220?'…':''):'';
 const notice=edited
  ?'本片为架空历史与地理创作，涉及国家存续、区划历史事件、民族构成与外交评价均属虚构推演，图表含按设定疆界计算的估算值。'
  :'本片依据最终选区与公开统计资料呈现地形、水文、景观、区划、人口、民族、经济、城市与外交概况。';
 const credits=[
  `地图制作与渲染用 Nomos Studio${trackDisplay(music.track)?`，配乐《${trackDisplay(music.track)}》`:''}。`,
  draft.cityStats||draft.nationalPopulation||draft.nationalGdp?'人口和城区估算采用欧盟委员会 JRC 的 GHS-POP、GHS-SMOD R2023A。':'',
  '地名参考 Natural Earth 和 © OpenStreetMap 贡献者（ODbL）。',
  draft.nationalGdp?'GDP 与人口基准参考世界银行 WDI（CC BY 4.0）。':'',
  draft.script.ethnicity?.censusScope?'民族与族裔分布参考 U.S. Census Bureau 2020 普查小区数据。':draft.script.ethnicity?`民族分布参考 ${ethnicMapCredit}。`:'',
  hasFlow?'境内河网平均流量估算参考 HydroRIVERS v1.0 / HydroSHEDS（© WWF 等）。':'',
 ].filter(Boolean).join('');
 const description=[intro,summary,notice,credits].filter(Boolean).join('\n\n').slice(0,2000);
 const tags=[...new Set([
  'Nomos',
  ...(edited?['架空世界观','架空历史','地图推演','架空地理']:['世界地理','国家地理','地图科普']),
  draft.name,
 ].map(t=>t.trim()).filter(t=>t&&Array.from(t).length<=20))].slice(0,10);
 return {
  schemaVersion:1,
  kind:'country-intro',
  title,
  description,
  declaration:edited?'含虚构演绎内容':'',
  partition:edited?'游戏':'知识',
  tags,
 };
}
export function filmPath(output:string,root=library){
 if(/^country-[A-Z]{3}-[a-f0-9-]{36}\.mp4$/.test(output))return join(EXPORTS,output);
 if(/^([\p{L}\p{N}_·-]{1,48})-\d{8}-\d{6}-[0-9a-f]{12}\/\1-成片\.mp4$/u.test(output))return join(root,output);
 const parts=output.split('/');
 if(parts.length===2){
  const [folder,file]=parts;
  if(folder&&!folder.startsWith('.')&&!folder.includes('\\')&&folder===normalizeVideoTitle(folder)&&file===folder+'.mp4')return join(root,output);
 }
 return undefined;
}

export async function packageFilm(draft:PackageDraft,dir:string,music:{file:string;start:number;track:string},
 scene:unknown,signal:AbortSignal,encode:(stage:string,filename:string)=>Promise<void>,root=library){
 const hasFlow=Boolean(draft.maxFlow??(scene as {profile?:{maxFlow?:unknown}}|undefined)?.profile?.maxFlow);
 const form=countryVideoInfo(draft,music,hasFlow);
 const name=form.title;
 const folder=name;
 const filename=name+'.mp4',output=folder+'/'+filename;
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
    text.push(`${p.year} 年人口密度场估算，全国总人口约 ${Math.round(p.population)} 人，排名 ${p.rank}/${p.sample}，与${p.comparison.name}最接近。`,
     `按最终选区面积 ${p.areaKm2.toFixed(2)} 平方公里计算，人口密度约为每平方公里 ${Number(p.density.toPrecision(4))} 人，排名 ${p.densityRank}/${p.sample}。`);
   }
   if(key==='economy'&&draft.nationalGdp){
    const g=draft.nationalGdp;
    text.push(`${g.year} 年名义 GDP 约 ${Math.round(g.usd)} 美元，估算排名 ${g.rank}/${g.sample}。人口密度场积分约 ${Math.round(g.population)} 人，人均 GDP 约 ${Math.round(g.perCapitaUsd)} 美元，估算排名 ${g.perCapitaRank}/${g.perCapitaSample}。`,
     `总量最接近${g.comparison.name}，约为其 ${(100*g.usd/g.comparison.usd).toFixed(1)}%。`,
     '世界银行 WDI 现价美元与人口覆盖检查，按经济场分摊，以 GHS-POP 人口密度场积分计算人均。https://data.worldbank.org/indicator/NY.GDP.MKTP.CD');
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
  await writeVideoForm(stage,form,name);
  await writeFile(join(stage,'draft.json'),JSON.stringify({...draft,output,audio},null,2));
  await writeFile(join(stage,'scene.json'),JSON.stringify(scene));
  await generateFilmCovers(stage,signal,name);
  await encode(stage,filename);
  signal.throwIfAborted();
  await replaceVideoFolder(stage,join(root,name));
  return output;
 }catch(error){
  await rm(stage,{recursive:true,force:true});
  throw error;
 }
}
