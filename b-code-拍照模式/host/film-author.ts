import {randomUUID} from 'node:crypto';
import {readMusicClip} from '../../b-code-共享组件/media/host/music-clip.js';
import {existsSync} from 'node:fs';
import {coverFiles} from './film-cover.js';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {createRequire} from 'node:module';
import {readSelection,writeSelection} from './selection-store.js';
import {parseCountryPhotoRequest} from '../contracts/country-photo.js';
import {filmPath,packageFilm} from './film-package.js';
import {checkText,filmTool,rounds,roundKey,roundLabel,writingContext,writingHelp,divisionMarkerTopic,authorNote,nextRound,minChars,maxChars,lineLimit,fillRound,makeProfile,renameCities,type FilmScript,type Round} from '../contracts/film-script.js';
import {economyShares,type EconomyShare} from './film-economy.js';
import {terrainShares,rankArea} from './film-terrain.js';
import {selectionRows} from './film-grid.js';
import {landscapeShares} from './film-landscape.js';
import {riverStats} from './film-rivers.js';
import {parseDiplomacy,type Neighbor} from '../../b-code-共享组件/media/contracts/diplomacy.js';
import {diplomaticAtlas} from './film-diplomacy.js';
import {divisionStats,selectedPopulation,rankPopulation,populationYear} from './film-population.js';
import {fieldGdp,gdpYear,rankGdp,verifiedGdp} from './film-gdp.js';
import {editedSubject,prepareEthnicity,ethnicChart,usCensusArea,type EthnicTable,type Supplement} from './film-ethnicity.js';
import {cityStats} from './film-cities.js';
import {filmCamera,diplomaticBearing,diplomaticCamera,colorEthnicChart,videoPath,filmTimeline,checkMarkerView,markerSeconds,type FilmMarkers,type FilmCity,type PhotoFilmScene} from '../contracts/photo-video.js';
import {CODE,EXPORTS,NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';
import {resolvePhotoSubject} from './country-photo.js';
import {renderReferences,exportFilm} from './export-photo-video.js';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import type {MapAppearance} from '../../b-code-共享组件/media/contracts/map-appearance.js';

const root=join(EXPORTS,'film-drafts');
const require=createRequire(import.meta.url);
const identifier=(id:unknown)=>{
 if(typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))throw Error('编号无效');
 return id;
};
const json=(data:unknown)=>({type:'text',text:JSON.stringify(data)});
type Draft={name:string;country:string;edited:boolean;script:FilmScript;
 parent?:string;capital?:PhotoFilmScene['capital'];selection?:string;
 neighbors?:Neighbor[];
 ethnicTable?:EthnicTable;officialSupplement?:Supplement;
 ethnicContext?:PhotoFilmScene['ethnicContext'];
 ethnicAreas?:{id:number;name:string;area:string;lon:number;lat:number}[];
 referenceLayout?:string;
 referenceAppearance?:MapAppearance;
 setting?:string;notes?:Partial<Record<Round,string>>;cityLabels?:FilmCity[];
 cityStats?:Awaited<ReturnType<typeof cityStats>>;cityWarning?:string;
 nationalGdp?:ReturnType<typeof rankGdp>;gdpSource?:string;gdpWarning?:string;gdpPopulation?:number;
 economyShares?:EconomyShare[];economyWarning?:string;
 divisionStats?:Awaited<ReturnType<typeof divisionStats>>;divisionWarning?:string;
 regionalEconomyWarning?:string;
 nationalArea?:ReturnType<typeof rankArea>;areaWarning?:string;
 nationalPopulation?:ReturnType<typeof rankPopulation>;populationWarning?:string;
 terrainShares?:Awaited<ReturnType<typeof terrainShares>>;terrainWarning?:string;
 landscapeShares?:Awaited<ReturnType<typeof landscapeShares>>;landscapeWarning?:string;
 maxFlow?:Awaited<ReturnType<typeof riverStats>>['maxFlow'];omitFlow?:boolean;riverWarning?:string;riverFlowAttempted?:boolean;riverAutoFailed?:boolean;
 music?:{track:string;start:number;clipId:string};output?:string};
// Keep the persisted draft intact. Only send the data needed to write this layer.
export function stageContext(d:Draft,key?:Round){
 const {nativeName,flag,lines,markers,rivers,riverSource,riverEstimated}=d.script;
 const stats=d.divisionStats;
 const data=()=>{
  switch(key){
   case 'terrain':return {nationalArea:d.nationalArea,areaWarning:d.areaWarning,terrainShares:d.terrainShares,terrainWarning:d.terrainWarning};
   case 'water':return {rivers,riverSource,riverEstimated,maxFlow:d.maxFlow,omitFlow:d.omitFlow,riverWarning:d.riverWarning};
   case 'landscape':return {landscapeShares:d.landscapeShares,landscapeWarning:d.landscapeWarning};
   case 'divisions':return {divisionStats:stats&&{areaTop:stats.areaTop},divisionWarning:d.divisionWarning};
   case 'population':return {nationalPopulation:d.nationalPopulation,populationWarning:d.populationWarning,
    divisionStats:stats&&{year:stats.year,top:stats.top},divisionWarning:d.divisionWarning};
   case 'ethnicity':return {ethnicTable:d.ethnicTable,officialSupplement:d.officialSupplement,ethnicContext:d.ethnicContext,ethnicAreas:d.ethnicAreas};
   case 'economy':return {nationalGdp:d.nationalGdp,gdpSource:d.gdpSource,gdpWarning:d.gdpWarning,gdpPopulation:d.gdpPopulation,
    economyShares:d.economyShares,economyWarning:d.economyWarning,divisionStats:stats&&{year:stats.year,economy:stats.economy},
    regionalEconomyWarning:d.regionalEconomyWarning,divisionWarning:d.divisionWarning};
   case 'cities':return {cityStats:d.cityStats,cityWarning:d.cityWarning};
   case 'diplomacy':return {neighbors:d.neighbors};
  }
 };
 return {name:d.name,country:d.country,edited:d.edited,parent:d.parent,selection:d.selection,capital:d.capital,
  output:d.output,music:d.music,completedStages:Object.keys(lines),
  ...(key?{setting:d.setting,cityLabels:key==='complete'?undefined:d.cityLabels,
   script:{nativeName,flag,lines:{complete:lines.complete,[key]:lines[key]},
    markers:key!=='complete'&&markers?.[key]?{[key]:markers[key]}:undefined,
    ethnicity:key==='ethnicity'?d.script.ethnicity:undefined,diplomacy:key==='diplomacy'?d.script.diplomacy:undefined},
   notes:d.notes?.[key]?{[key]:d.notes[key]}:undefined,...data()}:{} )};
}
type Job={state:'preparing'|'exporting';progress:number;abort:AbortController;started:number;phase?:string;done?:Promise<void>};
const jobs=new Map<string,Job>();
const busy=new Set<string>();
export const filmBusy=()=>jobs.size>0;
const folder=(id:string)=>join(root,identifier(id));
const referenceLayout='core-palette-073';
const layoutFor=(country:string)=>usCensusArea(country)?'us-tracts-2020-v15':referenceLayout;
async function prepareRegions(scene:PhotoFilmScene,draft:Draft,dir:string,signal:AbortSignal){
 draft.edited=editedSubject(scene);
 if(draft.edited)scene.subjectLabel={name:draft.name,nativeName:draft.script.nativeName};
 scene.diplomacyMap=(await diplomaticAtlas(scene,NOMOS_RENDER_URL,signal)).discover();
 draft.neighbors=scene.diplomacyMap.neighbors;
 scene.diplomacyReference=draft.script.diplomacy;
 const {table,supplement}=await prepareEthnicity(scene,draft.country,NOMOS_RENDER_URL,signal);
 draft.ethnicTable=draft.edited?undefined:table;
 draft.officialSupplement=draft.edited?undefined:supplement;
 draft.ethnicContext=scene.ethnicContext;
 if(draft.script.ethnicity&&!scene.usCensus)colorEthnicChart(draft.script.ethnicity,scene);
 draft.ethnicAreas=scene.ethnicRegions!.map(({id,name,area,lon,lat})=>({id,name,area,lon,lat}));
 await save(join(dir,'scene.json'),scene);
}
async function save(file:string,data:unknown){
 const tmp=file+'.'+randomUUID()+'.tmp';
 await writeFile(tmp,JSON.stringify(data));
 await rename(tmp,file);
}
async function ensureRiverStats(draft:Draft,scene:PhotoFilmScene,signal:AbortSignal,retryFailed=false){
 if(draft.script.rivers!==undefined){
  const missingSource=!draft.script.riverSource;
  if(missingSource){
   draft.script.riverSource='已保存的作者河长排名；原稿未记录资料来源。';
   draft.riverWarning='旧稿已有手填河长排名，但未保存来源；请核对后再引用。';
  }
  if(draft.riverAutoFailed&&!retryFailed)return;
  if((!draft.maxFlow&&!draft.riverFlowAttempted)||(draft.riverAutoFailed&&retryFailed)){
   draft.riverFlowAttempted=true;
   try{
    const result=await riverStats(scene,signal);draft.maxFlow??=result.maxFlow;draft.riverAutoFailed=false;
    if(draft.script.riverEstimated){draft.script.rivers=result.rivers;draft.script.riverSource=result.source;}
    if(missingSource)draft.riverWarning='旧稿已有手填河长排名，但未保存来源；请核对后再引用。';
    else if(result.rivers.length===0)draft.riverWarning='当前选区未得到具名河线样本；这不表示境内无河。';
    else if(!draft.maxFlow)draft.riverWarning='没有可用的境内平均流量记录，未显示流量数值。';
    else delete draft.riverWarning;
   }catch(error){signal.throwIfAborted();draft.riverAutoFailed=true;console.warn('境内平均流量估算不可用',error);draft.riverWarning='NomosData 境内流量估算不可用；未生成流量结论。';}
  }
  return;
 }
 draft.riverFlowAttempted=true;
 try{
  const result=await riverStats(scene,signal);
  draft.script.rivers=result.rivers;
  draft.script.riverSource=result.source;
  draft.script.riverEstimated=true;
  draft.maxFlow=result.maxFlow;
  draft.riverAutoFailed=false;
  if(result.rivers.length===0)draft.riverWarning='当前选区未得到具名河线样本；这不表示境内无河。';
  else if(!result.maxFlow)draft.riverWarning='没有可用的境内平均流量记录，未显示流量数值。';
  else delete draft.riverWarning;
 }catch(error){
  signal.throwIfAborted();
  console.warn('境内河流估算不可用',error);
  draft.script.rivers=[];
  draft.script.riverSource='NomosData 境内河流估算不可用；没有生成无河结论。';
  draft.script.riverEstimated=true;
  delete draft.maxFlow;draft.riverAutoFailed=true;
  draft.riverWarning='NomosData 河流数据或最终疆界匹配不可用，当前未生成河流排名或流量结论。请勿据此声称境内无河。可稍后重试或用核实资料手动更正。';
 }
}
async function load(file:string){
 try{return JSON.parse(await readFile(file,'utf8'));}
 catch{throw Error('找不到选区或草稿，请核对编号或重新开始');}
}
async function preparePopulation(draft:Draft,scene:PhotoFilmScene,signal:AbortSignal){
 const stats=draft.divisionStats;
 try{
  const population=stats?.year===populationYear&&stats.population>0?stats.population:
   draft.nationalGdp?.year===populationYear?draft.nationalGdp.population:
   await selectedPopulation(scene,populationYear,signal);
  if(populationYear===gdpYear)draft.gdpPopulation=population;
  draft.nationalPopulation=rankPopulation(population,draft.nationalArea?.areaKm2,draft.edited?undefined:scene.subjectId);
  if(!draft.nationalPopulation)draft.populationWarning='人口密度场或面积缺失，省略全国人口、密度和世界名次。';
 }catch(error){
  signal.throwIfAborted();
  console.warn('全国人口排名不可用',error);
  draft.populationWarning='全国人口数据不可用，请勿推测总数、密度或排名。';
 }
}
async function prepareGdp(draft:Draft,scene:PhotoFilmScene,signal:AbortSignal){
 delete draft.gdpWarning;
 try{
  draft.gdpPopulation=draft.nationalPopulation?.year===gdpYear?draft.nationalPopulation.population:
   draft.gdpPopulation||await selectedPopulation(scene,gdpYear,signal);
  if(!(draft.gdpPopulation>0))throw Error('人口密度场没有有效人口，无法计算人均 GDP');
  if(draft.edited&&!draft.economyShares?.length){
   draft.economyShares=await economyShares(scene.subjectId,scene.photoEdits??[],signal);
   draft.economyWarning='份额按来源地经济场积分分摊。整区计一次，边界和小岛有网格误差。空值不是零。';
  }
  const parts=draft.edited?draft.economyShares:[{iso:draft.country,name:draft.name,share:1,whole:true}];
  const usd=fieldGdp(parts);
  if(!usd)throw Error('缺少同年 GDP 或经济场分配权重');
  draft.nationalGdp=rankGdp(usd,draft.gdpPopulation,draft.edited?undefined:draft.country);
 }catch(error){
  signal.throwIfAborted();
  draft.gdpWarning=(error as Error).message+(draft.gdpPopulation>0?'。经济轮请核实最终选区 2025 年名义 GDP，填写 gdpUsd 和含年份、来源链接、算式的 notes。':'。请检查人口密度场并重读经济轮。');
 }
}
function needsCityStats(draft:Draft){
 return !draft.cityWarning&&!draft.cityStats?.worldCount;
}
function needsTerrainStats(draft:Draft){
 return (!draft.nationalArea&&!draft.areaWarning)||(!draft.terrainShares&&!draft.terrainWarning);
}
function needsDivisionStats(draft:Draft){
 return !draft.divisionWarning&&(!draft.divisionStats?.areaTop?.length||(!draft.divisionStats.economy&&!draft.regionalEconomyWarning));
}
async function prepareCharts(draft:Draft,scene:PhotoFilmScene,signal:AbortSignal){
 if(needsCityStats(draft))try{
  draft.cityStats=await cityStats(scene,signal,draft.cityStats);
  if(draft.cityStats&&!draft.cityStats.worldCount)draft.cityWarning='城市场与全球归属表版本不符，保留国内榜，省略世界名次。';
  if(!draft.cityStats)draft.cityWarning='选区内没有符合统计口径的城市样本。省略榜单，不据此推断境内没有城市。';
 }catch(error){
  signal.throwIfAborted();
  console.warn('城市人口排名不可用',error);
  draft.cityWarning=draft.cityStats?'暂时无法补算全球名次，保留原有国内榜。':'城市人口数据不可用，省略榜单和人口名次。请核实首都与著名城市后讲解。';
 }
 if(needsDivisionStats(draft))try{
  delete draft.regionalEconomyWarning;
  draft.divisionStats=await divisionStats(scene,draft.country,signal);
  if(!draft.divisionStats.economy)draft.regionalEconomyWarning='经济场缺失、积分为零或区划覆盖不足，省略省级经济榜和省级名次。';
 }catch(error){
  signal.throwIfAborted();
  console.warn('一级行政区人口积分失败',error);
  if(!draft.divisionStats?.areaTop?.length)draft.divisionWarning=draft.divisionStats?.top?.length?'无法补算面积榜，省略面积名次与数值。人口榜沿用原稿。':'人口密度场或一级区划覆盖不足，省略省级面积榜和人口榜。全国数据以 nationalArea 和 nationalPopulation 为准。';
  if(!draft.divisionStats?.economy)draft.regionalEconomyWarning='人口密度场或一级区划不可用，省略省级经济榜和省级名次。';
 }
 if(needsTerrainStats(draft)){
  const rows=selectionRows(scene);
  if(!draft.nationalArea){
   draft.nationalArea=rankArea(rows,draft.edited?undefined:scene.subjectId);
   if(!draft.nationalArea)draft.areaWarning='选区未覆盖有效网格，省略面积和名次，不能按零面积计算。';
  }
  if(!draft.terrainShares&&!draft.terrainWarning)try{
   draft.terrainShares=await terrainShares(rows,signal);
  }catch(error){
   signal.throwIfAborted();
   console.warn('地形占比计算失败',error);
   draft.terrainWarning='高度场不可用或境内样本不足，本轮不绘制饼图。请勿推测各类地形占比。';
  }
 }
 if(!draft.nationalPopulation&&!draft.populationWarning)await preparePopulation(draft,scene,signal);
 if(!draft.nationalGdp&&!draft.gdpWarning)await prepareGdp(draft,scene,signal);
 if(!draft.landscapeShares&&!draft.landscapeWarning)try{
  draft.landscapeShares=await landscapeShares(scene,signal);
 }catch(error){
  signal.throwIfAborted();
  console.warn('景观占比计算失败',error);
  draft.landscapeWarning='景观分类源图不可用或境内样本不足，本轮不绘制饼图。请勿推测各类景观占比。';
 }
}
export async function flagImage(flag:FilmScript['flag']){
 if(typeof flag!=='string')return;
 if(flag==='lowlands-lion')return 'data:image/png;base64,'+(await readFile(join(CODE,'viewer','lowlands-lion.png'))).toString('base64');
 if(flag==='bourbon')return 'data:image/svg+xml;base64,'+(await readFile(join(CODE,'viewer','bourbon.svg'))).toString('base64');
 if(!/^[a-z]{2}$/.test(flag))throw Error('国旗编号无效');
 try{
  const file=require.resolve('flag-icons/flags/4x3/'+flag+'.svg');
  return 'data:image/svg+xml;base64,'+(await readFile(file)).toString('base64');
 }catch{throw Error('没有该国旗，请核对 ISO 两字母代码或填写色条');}
}
export async function saveFilmSelection(input:unknown){
 const selection=parseCountryPhotoRequest(input);
 if(selection.date)throw Error('请切回 2000 年基准地图');
 const {selection:id}=await writeSelection(input);
 return {selection:id};
}
function startJob(id:string,state:Job['state'],work:(job:Job)=>Promise<void>){
 const abort=new AbortController();
 const job:Job={state,progress:0,abort,started:Date.now()};
 jobs.set(id,job);
 job.done=work(job).catch(async err=>{
  await save(join(folder(id),'error.json'),{message:abort.signal.aborted?'任务已取消':String(err.message??err)}).catch(console.error);
 }).finally(()=>jobs.delete(id));
 return {content:[json({session:id,state,next:state==='preparing'?'用 read 和 waitSeconds:25 等待并取本轮图文':'用 status 查询导出进度',pollSeconds:5})]};
}
async function invoke(a:Record<string,unknown>,occupied:boolean){
 const {action}=a;
 const wait=Number(a.waitSeconds??0);
 if(!Number.isInteger(wait)||wait<0||wait>25)throw Error('waitSeconds 须为 0 至 25 的整数');
 if(a.image!==undefined&&!['preview','full','none'].includes(String(a.image)))throw Error('image 须为 preview、full 或 none');
 if(action==='start'){
  if(occupied||filmBusy())throw Error('已有出图或导出任务');
  if(Boolean(a.selection)===Boolean(a.country))throw Error('请传入 country 或 selection 其中一项');
  const legacy=a.selection?join(root,identifier(a.selection)+'.selection.json'):'';
  const input=a.selection?(existsSync(legacy)?await load(legacy):await readSelection(identifier(a.selection))):
   {country:a.country,size:'standard',displayQuality:a.displayQuality};
  const selection=parseCountryPhotoRequest(input);
  if(selection.date)throw Error('暂不支持历史日期');
  const setting=authorNote(a.setting);
  const title=a.name===undefined?undefined:checkText(a.name,48,'中文国名 name');
  const nativeName=a.nativeName===undefined?undefined:checkText(a.nativeName,48,'本地国名 nativeName');
  const capital=a.capital as PhotoFilmScene['capital'];
  if(capital!==undefined&&(!capital||!Number.isFinite(capital.lon)||!Number.isFinite(capital.lat)||
    Math.abs(capital.lon)>180||Math.abs(capital.lat)>85))throw Error('请用经纬度指定首都位置');
  const id=randomUUID(),dir=folder(id);
  await mkdir(dir,{recursive:true});
  if(occupied||filmBusy())throw Error('已有任务，请稍后重试');
  return startJob(id,'preparing',async job=>{
   const signal=AbortSignal.any([job.abort.signal,AbortSignal.timeout(300000)]);
   job.phase='解析选区';
   const {id:subjectId,rings,photoEdits,name,baseRings,baseIsos,parent}=await resolvePhotoSubject({...selection,origin:NOMOS_RENDER_URL,signal});
   const scene:PhotoFilmScene={subjectId,capital,rings,baseRings,baseIsos,photoEdits,
    customNames:Object.fromEntries((selection.customCountries??[]).map(c=>[c.id,c.name])),displayQuality:Number(selection.displayQuality??1)};
   if(title&&!editedSubject(scene))throw Error('仅改界或自建国家可指定 name');
   const draft:Draft={country:selection.country,name:title??name,parent,capital,selection:a.selection as string|undefined,
    edited:false,setting,referenceLayout:layoutFor(selection.country),script:{nativeName,lines:{}}};
   job.phase='核对边界和民族分布';
   await prepareRegions(scene,draft,dir,signal);
   job.phase='绘制参考图并统计';
   draft.referenceAppearance=await readRenderAppearance(NOMOS_RENDER_URL,signal);
   // Drawing uses the prepared scene. Independent statistics only update the draft.
   const drawing=renderReferences(scene,dir,signal,draft.referenceAppearance).then(labels=>{
    draft.cityLabels=labels;job.phase='汇总统计';
   });
   const statistics=(async()=>{
    await ensureRiverStats(draft,scene,signal);
    await prepareCharts(draft,scene,signal);
    job.phase='绘制参考图';
   })();
   const results=await Promise.allSettled([drawing,statistics]);
   for(const result of results)if(result.status==='rejected')throw result.reason;
   signal.throwIfAborted();
   await save(join(dir,'draft.json'),draft);
  });
 }
 const id=identifier(a.session),dir=folder(id);
 let job=jobs.get(id);
 if(action==='cancel'){
  if(!job)throw Error('没有正在执行的任务');
  job.abort.abort();
  return {content:[json({session:id,state:'cancelling'})]};
 }
 if(job){
  if(action!=='status'&&action!=='read')throw Error('请等待当前任务结束');
  if(wait&&job.done){
   let timer:ReturnType<typeof setTimeout>|undefined;
   try{
    await Promise.race([job.done,new Promise<void>(resolve=>{timer=setTimeout(resolve,wait*1000);})]);
   }finally{clearTimeout(timer);}
   job=jobs.get(id);
  }
  if(job)return {content:[json({session:id,state:job.state,phase:job.phase,elapsedSec:Math.floor((Date.now()-job.started)/1000),
   progress:job.state==='exporting'?job.progress:undefined,pollSeconds:5,next:job.state==='preparing'?'继续 read，传 waitSeconds:25':'用 status 查导出进度'})]};
 }
 if(busy.has(id))throw Error('正在更新草稿，请稍后重试');
 busy.add(id);
 try{
  const file=join(dir,'draft.json'),errFile=join(dir,'error.json');
  const failure=await readFile(errFile,'utf8').then(s=>JSON.parse(s).message).catch(()=>undefined);
  if(failure&&(action==='status'||!existsSync(file)))throw Error(failure+'。导出失败可用 read 检查草稿并重试。');
  const draft:Draft=await load(file);
  const brief=action==='status'&&a.verbose!==true;
  const usa=!draft.edited&&usCensusArea(draft.country);
  const needsCensusReview=usa&&!/^us-tracts-2020-v(?:[1-9]|1[0-5])$/.test(draft.referenceLayout??'');
  if(!brief&&needsCensusReview){
   // Preserve old text and markers. Review the updated distribution before exporting.
   if(action!=='read'&&action!=='status')throw Error('请先 read 民族轮，按 2020 普查小区核对原稿');
   if(occupied||filmBusy())throw Error('请等待当前出图或导出任务结束');
   return startJob(id,'preparing',async job=>{
    const snapshot=await load(join(dir,'scene.json'));
    await prepareRegions(snapshot,draft,dir,job.abort.signal);
    draft.referenceAppearance=await readRenderAppearance(NOMOS_RENDER_URL,job.abort.signal);
    draft.cityLabels=await renderReferences(snapshot,dir,job.abort.signal,draft.referenceAppearance);
    delete draft.script.ethnicity;
    delete draft.output;
    draft.referenceLayout=layoutFor(draft.country);
    await save(file,draft);
   });
  }
  const hadRiverData=draft.script.rivers!==undefined;
  let scene:PhotoFilmScene|undefined;
  const needsRiverCalc=!brief&&(!hadRiverData||(!draft.maxFlow&&!draft.riverFlowAttempted)||Boolean(draft.riverAutoFailed&&action==='read'));
  if(needsRiverCalc){scene=await load(join(dir,'scene.json'));await ensureRiverStats(draft,scene,AbortSignal.timeout(90000),action==='read');}
  const riverBackfilled=needsRiverCalc;
  // Older drafts retain the original selection. Reuse any existing chart data.
  if(action==='read'&&(a.stage==='divisions'||a.stage==='population'||a.stage==='economy')&&(!draft.divisionStats?.areaTop?.length||!draft.divisionStats.economy)){
   delete draft.divisionWarning;delete draft.regionalEconomyWarning;
  }
  if(action==='read'&&a.stage==='cities'&&!draft.cityStats?.worldCount)delete draft.cityWarning;
  if(action==='read'&&a.stage==='economy')delete draft.gdpWarning;
  if(action==='read'&&(a.stage==='terrain'||a.stage==='population')){
   delete draft.areaWarning;delete draft.populationWarning;
  }
  const needsCharts=(!draft.nationalPopulation&&!draft.populationWarning)||(!draft.nationalGdp&&!draft.gdpWarning)||
   needsCityStats(draft)||needsDivisionStats(draft)||needsTerrainStats(draft)||(!draft.landscapeShares&&!draft.landscapeWarning);
  if(!brief&&needsCharts){
   scene??=await load(join(dir,'scene.json'));
   await prepareCharts(draft,scene,AbortSignal.timeout(90000));
  }
  const musicFile=(token:string)=>join(dir,identifier(token)+'.audio');
  if(action==='fill'){
   const previousName=draft.script.nativeName;
   draft.script=fillRound(draft.script,a);
   if(draft.edited&&previousName!==draft.script.nativeName)draft.referenceLayout=undefined;
   if(a.cityNames!==undefined)draft.cityStats=renameCities(draft.cityStats,a.cityNames);
   const key=roundKey(a.stage);
   if(key==='water'&&(a.rivers!==undefined||a.riverSource!==undefined)){
    draft.riverAutoFailed=false;
    if(draft.maxFlow)delete draft.riverWarning;
    else draft.riverWarning='河长排名已按手动来源更正，但境内可用平均流量记录缺失。';
   }
   if(key!=='complete'){
    scene??=await load(join(dir,'scene.json'));
    const points=draft.script.markers![key]!;
    if(key==='diplomacy'){
     if(!scene.diplomacyMap)throw Error('请先 read 外交轮，刷新周边国家');
     const regional=diplomaticCamera(scene,filmCamera(scene.rings));
     checkMarkerView(scene.rings,points,regional,diplomaticBearing,draft.nationalArea?.areaKm2);
     (await diplomaticAtlas(scene,NOMOS_RENDER_URL,AbortSignal.timeout(30000))).check(points,scene.diplomacyMap);
    }else checkMarkerView(scene.rings,points,undefined,0,draft.nationalArea?.areaKm2);
   }
   const note=authorNote(a.notes);
   if(a.gdpUsd!==undefined){
    if(key!=='economy'||draft.nationalGdp?.basis==='field')throw Error('仅在经济轮缺少自动折算依据时可补录 gdpUsd');
    draft.nationalGdp=rankGdp(verifiedGdp(a.gdpUsd,note),draft.gdpPopulation,draft.edited?undefined:draft.country,'verified');
    draft.gdpSource=note;
    delete draft.gdpWarning;
   }
   if(key==='economy'&&!draft.nationalGdp)throw Error(draft.gdpWarning||'请先核实经济轮全国 GDP');
   if(key==='diplomacy'){
    const proof=note??(a.lines===undefined&&a.diplomacy===undefined?draft.notes?.diplomacy:undefined);
    draft.script.diplomacy=parseDiplomacy(a.diplomacy??draft.script.diplomacy,scene!.diplomacyMap!,draft.edited,proof??'');
   }
   if(key==='ethnicity'){
    if(a.ethnicity!==undefined||!draft.script.ethnicity){
     draft.script.ethnicity=ethnicChart(a.ethnicity,draft.edited,draft.ethnicTable,scene!,draft.officialSupplement);
    }
    const proof=note??(a.lines===undefined&&a.ethnicity===undefined?draft.notes?.ethnicity:undefined);
    if(!proof||(!draft.edited&&!/https?:\/\/[^\s/]+\.[^\s/]+/i.test(proof)))
     throw Error('民族轮 notes 需记录设定或现实民族关系与聚居地的依据链接');
   }
   if(a.omitFlow!==undefined){
    if(key!=='water'||typeof a.omitFlow!=='boolean'||(a.omitFlow&&!note))throw Error('隐藏存疑流量须在水文轮 notes 说明依据');
    draft.omitFlow=a.omitFlow;
   }
   if(note)(draft.notes??={})[key]=note;
   else if(a.lines!==undefined&&draft.notes)delete draft.notes[key];
   if(a.stage==='complete')await flagImage(draft.script.flag);
   delete draft.output;
  }else if(action==='select_music'){
   if(!draft.nationalGdp)throw Error(draft.gdpWarning||'请先核实经济轮全国 GDP');
   if(nextRound(draft.script))throw Error('请先完成十轮文案、九层标注和水文河长数据');
   const clipId=identifier(a.clipId);
   const {data,track,start}=await readMusicClip(clipId);
   await writeFile(musicFile(clipId),data);
   draft.music={track,start,clipId};delete draft.output;
  }else if(action==='export'){
   if(!draft.music||nextRound(draft.script))throw Error('需要完成全部介绍、九层标注、水文河长数据并试听选曲后才能导出');
   scene??=await load(join(dir,'scene.json'));
   if(usa){
    if(!scene.usCensus)throw Error('缺少美国普查小区数据，请重新生成参考图');
    draft.script.ethnicity=scene.usCensus;
   }
   scene.profile=makeProfile(draft.name,draft.script,await flagImage(draft.script.flag));
   scene.profile.riverEstimated=draft.script.riverEstimated;
   scene.profile.maxFlow=draft.omitFlow?undefined:draft.maxFlow;
   if(!draft.nationalGdp)throw Error(draft.gdpWarning||'请先 read 经济轮并核实全国 GDP 指标');
   scene.profile.nationalGdp=draft.nationalGdp;
   scene.profile.divisionStats=draft.divisionStats;
   scene.profile.cityStats=draft.cityStats;
   scene.profile.nationalArea=draft.nationalArea;
   scene.profile.nationalPopulation=draft.nationalPopulation;
   scene.profile.terrainShares=draft.terrainShares;
   scene.profile.landscapeShares=draft.landscapeShares;
   const music={file:musicFile(draft.music.clipId),start:draft.music.start,track:draft.music.track};
   await rm(errFile,{force:true});
   if(occupied||filmBusy())throw Error('已有出图或导出任务');
   return startJob(id,'exporting',async task=>{
    const appearance=await readRenderAppearance(NOMOS_RENDER_URL,task.abort.signal);
    if(draft.referenceLayout!==layoutFor(draft.country)||JSON.stringify(appearance)!==JSON.stringify(draft.referenceAppearance)){
     // Refresh staged references on direct export too. Keep the archived original intact.
     const snapshot={...scene,profile:undefined};
     await prepareRegions(snapshot,draft,dir,task.abort.signal);
     draft.cityLabels=await renderReferences(snapshot,dir,task.abort.signal,appearance);
     draft.referenceAppearance=appearance;
     scene={...snapshot,profile:scene.profile};
     draft.referenceLayout=layoutFor(draft.country);
    }
    draft.output=await packageFilm(draft,dir,music,scene,task.abort.signal,(stage,filename)=>
     exportFilm(scene,stage,filename,task.abort.signal,p=>task.progress=p,music,appearance));
    await save(file,draft);
   });
  }else if(action!=='read'&&action!=='status')throw Error('未知操作');
  const remaining=nextRound(draft.script);
  const incomplete=!draft.nationalGdp&&(!remaining||rounds.indexOf(remaining)>rounds.indexOf('economy'))?'economy':remaining;
  const pending=action==='status'&&draft.output?undefined:incomplete;
  const key=action==='read'&&a.stage!==undefined?roundKey(a.stage):pending;
  // Replace the neutral reference after the author supplies ratings.
  const repaint=action==='fill'&&a.stage==='diplomacy'&&a.diplomacy!==undefined;
  const appearance=repaint||key&&action==='read'?await readRenderAppearance(NOMOS_RENDER_URL):undefined;
  const stale=draft.referenceLayout!==layoutFor(draft.country)||!!appearance&&JSON.stringify(appearance)!==JSON.stringify(draft.referenceAppearance);
  if(!brief&&(repaint||(key&&stale))){
   if(occupied||filmBusy())throw Error('参考图需要刷新，请等待当前出图或导出任务结束');
   const response=startJob(id,'preparing',async job=>{
    const signal=AbortSignal.any([job.abort.signal,AbortSignal.timeout(300000)]);
    if(action==='fill'&&!repaint)await save(file,draft);
    const snapshot=scene??await load(join(dir,'scene.json'));
    const preset=appearance??await readRenderAppearance(NOMOS_RENDER_URL,signal);
    if(repaint&&!stale){
     await renderReferences({...snapshot,diplomacyReference:draft.script.diplomacy},dir,signal,preset,'diplomacy');
    }else{
     await prepareRegions(snapshot,draft,dir,signal);
     draft.cityLabels=await renderReferences(snapshot,dir,signal,preset);
    }
    draft.referenceLayout=layoutFor(draft.country);
    draft.referenceAppearance=preset;
    await save(file,draft);
    if(action==='fill'||!failure)await rm(errFile,{force:true});
   });
   const stage=repaint?'diplomacy':key;
   response.content[0]=json({session:id,state:'preparing',stage,pollSeconds:5,next:'用 read 传 waitSeconds:25 和 stage 读取 '+stage});
   return response;
  }
  if(action==='fill'||action==='select_music'||riverBackfilled||(!brief&&needsCharts))await save(file,draft);
  if(action==='fill'||action==='select_music')await rm(errFile,{force:true});
  const state=pending?'writing':draft.output?'done':draft.music?'ready':'music';
  const divisions=draft.divisionStats;
  const divisionHint=key==='divisions'&&divisions?.areaTop?.length
   ?`按境内面积估算，面积最大的是${divisions.areaTop[0].name}。产业和地名另行核实。`
   :key==='population'&&divisions?.top.length?`按 ${divisions.year} 年人口密度场估算，人口最多的是${divisions.top[0].name}。`:'';
  const economy=divisions?.economy;
  const economyHint=key==='economy'&&economy
   ?(economy.count>1?`经济场积分最高为${economy.top[0].name}，最低为${economy.weakest.name}。`:'仅有一个区，省略省际比较。')+
    (economy.count>1&&economy.highestPerCapita?`按 ${divisions!.year} 年人口密度场计算，人均经济场积分最高为${economy.highestPerCapita.name}。`:''):'';
  const filePath=draft.output?filmPath(draft.output):undefined;
  const [coverPath,coverPath4x3]=filePath&&draft.output?.includes('/')?coverFiles(basename(dirname(filePath))).map(name=>{
   const path=join(filePath,'..',name);
   return existsSync(path)?path:undefined;
  }):[];
  const info=a.verbose===true?{...draft,rivers:draft.script.rivers,riverSource:draft.script.riverSource,riverEstimated:draft.script.riverEstimated}
   :stageContext(draft,brief?undefined:key);
  const guidance=key&&!brief?{
   help:writingHelp(key,draft.edited,usa)+divisionHint+economyHint,minChars:minChars(key),maxChars:maxChars(key),maxLines:lineLimit(key),
   minMarkers:key!=='complete'?2:undefined,markerSeconds:key!=='complete'?markerSeconds:undefined,
   markerTopic:key==='divisions'?divisionMarkerTopic(draft.edited):undefined,context:writingContext(draft.edited,draft.parent)
  }:{};
  const next=brief&&key?'read 读取 '+key:key?'fill 传 session、stage、lines、notes 和 help 指定的字段':
   state==='music'?'用 nomos_music 查曲，试听最多 60 秒，按 durationSec 考虑曲长，再用 select_music 传 clipId':state==='ready'?'调用 export':undefined;
  const content:unknown[]=[json({session:id,state,...info,...guidance,pendingStage:pending,
   round:key?rounds.indexOf(key)+1:undefined,stage:key,title:key?roundLabel(key):undefined,
   durationSec:incomplete?undefined:filmTimeline(draft.script.markers as FilmMarkers).duration,next,
   download:draft.output?'/modes/country-photo/api'+videoPath+'/'+draft.output.split('/').map(encodeURIComponent).join('/'):undefined,
   file:filePath,coverPath,coverPath4x3})];
  if(key&&!brief&&a.image!=='none'){
   const preview=join(dir,key+'.preview.jpg');
   const path=a.image!=='full'&&existsSync(preview)?preview:join(dir,key+'.jpg');
   content.push({type:'image',mimeType:'image/jpeg',data:(await readFile(path)).toString('base64')});
  }
  return {content};
 }finally{busy.delete(id);}
}
export {filmTool,invoke as callFilmTool};
export function cancelFilmJobs(){
 for(const job of jobs.values())job.abort.abort();
}
