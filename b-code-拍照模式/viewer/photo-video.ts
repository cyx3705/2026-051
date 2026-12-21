import {meterShot} from '../contracts/film-lighting.js';
import {mixStamps} from './moving-labels.js';
export {mixStamps};
import {settlementName} from '../../../2026-052-NomosCore/b-code-图引擎/src/settlement-names.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/nomos-map.js';
import type {CityStamp} from '../../../2026-052-NomosCore/b-code-图引擎/src/city-surface.js';
import {chapterBlend,filmOwnerNames} from '../contracts/photo-video.js';
import {appendGlobeFill,DEG,GlobeCamera,lonLatToUnit,mercatorToLonLat,projectUnit,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {maskRenderer,paintMask} from './photo-mask.js';
import {drawMapHud,hudGroundScale} from '../../b-code-共享组件/map/index.js';
import {nomosFont} from '../../../2026-052-NomosCore/b-code-图引擎/src/dom.js';
import {diplomaticPalette} from '../../b-code-共享组件/media/contracts/diplomacy.js';
import {drawDiplomaticChart,drawNeighbors} from './diplomacy.js';
import {photoMap} from './photo-map.js';
import {loadPhotoCities,applyPhotoCities} from './photo-capitals.js';
import {photoOwnership} from '../contracts/country-photo.js';
import {colorEthnicChart,selectContext,photoFilm,filmColumn,filmMapLeft,stages,chapters,filmLayers,filmBackdropLayers,layerNames,diplomaticBearing,diplomaticCamera,filmCamera,filmTimeline,filmFrame,filmTrack,filmSunLongitude,type PhotoFilmScene,type FilmCity,type CountryProfile,type CityStats,type RegionalEconomy,type Stage} from '../contracts/photo-video.js';

const {width:w,height:h}=photoFilm;
// Restore colour separation after the print preset, before any names or cards.
// Keep the treatment local to the final boundary, including transferred land.
const subjectFilters:Partial<Record<Stage,string>>={
 terrain:'contrast(1.12)',
 landscape:'saturate(1.5)',divisions:'contrast(1.28) saturate(.78)',
 population:'saturate(1.75) contrast(1.13)',ethnicity:'saturate(1.6) contrast(1.08)',
 economy:'saturate(1.38) contrast(1.14)',
};
function drawSubject(ctx:CanvasRenderingContext2D,boundary:Path2D,source:CanvasImageSource,stage:Stage,ink?:HTMLCanvasElement){
 ctx.save();
 ctx.clip(boundary,'evenodd');
 ctx.filter=subjectFilters[stage]??'none';
 ctx.drawImage(source,0,0);
 if(ink){
  ctx.filter='none';
  ctx.drawImage(ink,0,0);
 }
 ctx.restore();
}
function surface(){
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 return canvas.getContext('2d')!;
}

const {x:margin,width:panelWidth}=filmColumn;
const chartRight=panelWidth-56;
export const photoHudPanel={...filmColumn,y:Math.round(26*w/1920),paint:panel};
function panel(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,width:number,height:number){
 ctx.save();
 ctx.shadowColor='rgba(19,25,22,.36)';ctx.shadowBlur=24;ctx.shadowOffsetY=8;
 ctx.fillStyle='#f9f5e9';ctx.fillRect(0,0,width,height);
 ctx.restore();
 ctx.strokeStyle='#282d27';ctx.lineWidth=2;ctx.strokeRect(0,0,width,height);
 ctx.strokeStyle='#a9874c';ctx.lineWidth=1;ctx.strokeRect(6,6,width-12,height-12);
 const inset=10,arm=10;
 ctx.strokeStyle='rgba(140,107,50,.85)';ctx.lineWidth=1.5;
 ctx.beginPath();
 for(const sx of [1,-1])for(const sy of [1,-1]){
  const x=sx>0?inset:width-inset,y=sy>0?inset:height-inset;
  ctx.moveTo(x,y+sy*arm);ctx.lineTo(x,y);ctx.lineTo(x+sx*arm,y);
 }
 ctx.stroke();
 ctx.textBaseline='middle';
 ctx.textAlign='left';
}

const shareColors={
 平原:'#438475',丘陵:'#d39d43',山地:'#a45238',高原:'#66648e',
 农田:'#d39d43',林地:'#377560',建设用地:'#a45238',草灌地:'#98a957',
 水域:'#427eae',湿生植被:'#56b4a8',裸地:'#957463',冰雪:'#a4c6df',
};
const ethnicPalette=['#26796e','#c87732','#506fa6','#a14953','#958441','#765787','#429baf','#887660'];
type Pin=ReturnType<typeof markerLayout>;
// Clip the GPU atlas first, then place text over it so the coast does not cut glyphs.
function drawEthnicity(ctx:CanvasRenderingContext2D,scene:PhotoFilmScene,globe:GlobeCamera,pose:GlobeFrame,outline:Path2D,pin?:Pin){
 const chart=scene.profile?.ethnicity??scene.usCensus,areas=scene.ethnicRegions??[];
 const labels:FilmCity[]=[];
 if(chart&&chart.basis!=='undivided'){
  for(const group of chart.groups){
   const point=group.lon!==undefined&&group.lat!==undefined?group:areas.find(a=>group.regionIds?.includes(a.id));
   if(point)labels.push({name:group.name,lon:point.lon,lat:point.lat});
  }
 }else{
  labels.push(...areas);
  for(const item of scene.ethnicContext??[])labels.push({...item,name:item.name+(item.kind==='statewide'?' · 全国分布':'')});
 }
 ctx.save();
 ctx.font='600 30px "Microsoft YaHei",sans-serif';
 ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.strokeStyle='#fff9e6';ctx.lineWidth=7;ctx.lineJoin='round';ctx.fillStyle='#262820';
 const boxes:number[][]=[];
 if(pin){
  const {p,left,top,width,height}=pin;
  boxes.push([p.x+left-12,p.y+top-12,p.x+left+width+12,p.y+top+height+12],[p.x-30,p.y-30,p.x+30,p.y+30]);
 }
 const shown:{name:string;x:number;y:number}[]=[];
 for(const {name,lon,lat} of labels){
  const {x,y,visible}=globe.projectLonLat(lon*DEG,lat*DEG,pose);
  if(!visible||!ctx.isPointInPath(outline,x,y,'evenodd'))continue;
  const width=Math.min(336,ctx.measureText(name).width),half=width/2+14;
  if(x-half<(scene.profile?filmMapLeft:0)||x+half>w||y<26||y>h-26)continue;
  if(shown.some(other=>other.name===name&&Math.hypot(x-other.x,y-other.y)<420))continue;
  if(boxes.some(([l,t,r,b])=>x+half>l&&x-half<r&&y+25>t&&y-25<b))continue;
  boxes.push([x-half,y-25,x+half,y+25]);
  shown.push({name,x,y});
  ctx.strokeText(name,x,y,width);ctx.fillText(name,x,y,width);
 }
 ctx.restore();
}
function chapterChart(p:CountryProfile,stage:Stage){
 if(stage==='diplomacy'&&p.diplomacy)return {diplomacy:p.diplomacy,height:310};
 if(stage==='ethnicity'&&p.ethnicity){
  const {basis,year,groups,censusScope}=p.ethnicity;
  if(censusScope)return {shares:groups,height:363,title:'种族与族裔',source:'美人口普查局 2020',
   credits:[censusScope==='美国相连48州及华盛顿特区'?'相连48州及华盛顿特区':censusScope,'小区人数最多类','西语裔单列','其余均为非西语裔'],ethnic:true};
  const source=basis==='fiction'?'架空设定':basis==='un'?'UN · '+year:'官方 · '+year;
  const credits=[basis==='undivided'?'统计未细分民族':'聚居范围示意','GeoEPR 2023 · HEG 2020','CC BY-NC-SA 4.0'];
  return {shares:groups,height:340,title:basis==='undivided'?'人口统计':'民族占比',source,credits,ethnic:true};
 }
 if(stage==='divisions'&&p.divisionStats?.areaTop?.length){
  const area=p.divisionStats.areaTop;
  return {area,height:54+34*area.length};
 }
 if(stage==='population'&&(p.nationalPopulation||p.divisionStats?.top.length)){
  const height=(p.nationalPopulation?178:0)+(p.divisionStats?.top.length?regionChartHeight:0);
  return {population:p.nationalPopulation,divisions:p.divisionStats,height};
 }
 if(stage==='cities'&&p.cityStats?.top.length){
  const height=54+34*p.cityStats.top.length+(p.cityStats.worldCount?cityRankHeight:0);
  return {cities:p.cityStats,height};
 }
 if(stage==='economy'){
  const regions=p.divisionStats?.economy?.top??[];
  if(p.nationalGdp||regions.length){
   const height=(p.nationalGdp?178:0)+(regions.length?regionChartHeight:0);
   return {gdp:p.nationalGdp,regions,height};
  }
 }
 if(stage==='water'&&p.rivers?.length)return {rivers:p.rivers,maxFlow:p.maxFlow,estimated:p.riverEstimated===true,height:50+32*p.rivers.length+(p.maxFlow?24:0)};
 if(stage==='terrain'&&(p.nationalArea||p.terrainShares?.length)){
  const height=(p.nationalArea?178:0)+(p.terrainShares?.length?264:0);
  return {nationalArea:p.nationalArea,shares:p.terrainShares??[],height,title:'地形占比',source:'高度场估算'};
 }
 if(stage==='landscape'&&p.landscapeShares)return {
  shares:p.landscapeShares,height:340,title:'景观占比',source:'2024 遥感估算',
  credits:['Sentinel-2 · CC BY 4.0','Impact Observatory','Microsoft · Esri'],
 };
}
type Chart=NonNullable<ReturnType<typeof chapterChart>>;
type RankBar={name:string;value:number;label:string};
function drawRankBars(ctx:CanvasRenderingContext2D,title:string,source:string,top:RankBar[]){
 ctx.fillStyle='#302d23';ctx.font=nomosFont(32,600);
 ctx.fillText(title,64,38,434);
 ctx.fillStyle='#765934';ctx.font=nomosFont(25);ctx.textAlign='right';
 ctx.fillText(source,chartRight,38,345);
 ctx.font=nomosFont(28);
 const start=114+Math.min(320,Math.max(...top.map(d=>ctx.measureText(d.name).width)));
 const span=chartRight-148-start;
 top.forEach(({name,value,label},i)=>{
  const y=77+i*34;
  ctx.fillStyle='#765934';ctx.font=nomosFont(23);ctx.fillText(String(i+1),81,y);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(28);ctx.fillText(name,start-16,y,start-114);
  ctx.fillStyle='#e4dfce';ctx.fillRect(start,y-10,span,20);
  ctx.fillStyle=i?'#36756b':'#ab542c';
  ctx.fillRect(start,y-10,span*value/top[0].value,20);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(28,600);ctx.fillText(label,chartRight,y,136);
 });
 ctx.textAlign='left';
}
function gdpAmount(usd:number){
 const [unit,label]=usd>=1e12?[1e12,'万亿']:usd>=1e8?[1e8,'亿']:[1e4,'万'];
 return Number((usd/unit).toPrecision(usd>=1e12?3:4)).toLocaleString('en-US',{maximumFractionDigits:4})+label;
}
const regionChartHeight=254;
function drawRegionColumns(ctx:CanvasRenderingContext2D,title:string,source:string,regions:RankBar[]){
 const span=chartRight-64,slot=span/regions.length,barWidth=Math.min(98,slot*.65);
 const labels=regions.map(({name})=>{
  const chars=Array.from(name.trim());
  if(chars.length*30<=slot-8)return [name];
  const cut=Math.ceil(chars.length/2);
  return [chars.slice(0,cut).join(''),chars.slice(cut).join('')];
 });
 const base=regionChartHeight-(labels.some(lines=>lines.length>1)?62:29);
 ctx.fillStyle='#302d23';ctx.font=nomosFont(32,600);ctx.textAlign='left';
 ctx.fillText(title,64,40,445);
 ctx.textAlign='right';ctx.font=nomosFont(25);ctx.fillStyle='#765934';
 ctx.fillText(source,chartRight,40,345);
 ctx.fillStyle='#b49762';ctx.fillRect(64,base,span,1);
 ctx.textAlign='center';
 regions.forEach(({value,label},i)=>{
  const x=64+slot*(i+.5);
  const height=value>0?Math.max(1,(base-105)*value/regions[0].value):0;
  const top=base-height;
  ctx.fillStyle=i?'#36756b':'#ab542c';
  ctx.fillRect(x-barWidth/2,top,barWidth,height);
  ctx.fillStyle=i?'#184b42':'#8b401f';ctx.font=nomosFont(34,600);
  ctx.fillText(label,x,top-23,slot-6);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(31);
  labels[i].forEach((line,j)=>ctx.fillText(line,x,base+27+33*j,slot-8));
 });
}
function drawRegionPanel(ctx:CanvasRenderingContext2D,summary:(()=>void)|undefined,title:string,source:string,regions:RankBar[]){
 ctx.save();
 if(summary){
  summary();
  if(regions.length){
   ctx.fillStyle='#b49762';ctx.fillRect(64,190,chartRight-64,1);
   ctx.translate(0,178);
  }
 }
 if(regions.length)drawRegionColumns(ctx,title,source,regions);
 ctx.restore();
}
export function drawNationalGdp(ctx:CanvasRenderingContext2D,g:CountryProfile['nationalGdp'],regions:RegionalEconomy[]){
 drawRegionPanel(ctx,g?()=>drawGdpSummary(ctx,g):undefined,'一级行政区经济占比','经济场积分 · 全国占比',
  regions.map(({name,percent})=>({name,value:percent,label:percent>0&&percent<.1?'<0.1%':percent.toFixed(1)+'%'})));
}
function populationAmount(people:number){
 const [unit,label]=people>=1e8?[1e8,'亿']:people>=1e4?[1e4,'万']:[1,'人'];
 return Number((people/unit).toPrecision(4)).toLocaleString('en-US',{maximumFractionDigits:3})+label;
}
export function drawNationalPopulation(ctx:CanvasRenderingContext2D,p:CountryProfile['nationalPopulation'],divisions?:CountryProfile['divisionStats']){
 const {unit,bars}=populationBars(divisions?.top??[]);
 const summary=p?()=>drawMetrics(ctx,[
  ['全国总人口',populationAmount(p.population),64,305],
  ['人口排名','第'+p.rank+'名',305,468],
  ['人口密度（人/km²）',p.density<.1?'<0.1':p.density.toLocaleString('en-US',{maximumFractionDigits:1}),468,690],
  ['密度排名','第'+p.densityRank+'名',690,chartRight],
 ],'人口',p.population/p.comparison.population,p.comparison.name,p.year+' 人口密度场 · 全球排名估算'):undefined;
 drawRegionPanel(ctx,summary,'一级行政区人口（'+unit+'）','GHS-POP · '+(divisions?.year??p?.year)+' 年估算',bars);
}
function drawGdpSummary(ctx:CanvasRenderingContext2D,g:NonNullable<CountryProfile['nationalGdp']>){
 drawMetrics(ctx,[
  ['GDP 总量',gdpAmount(g.usd),64,305],
  ['总量排名','第'+g.rank+'名',305,468],
  ['人均 GDP',Math.round(g.perCapitaUsd).toLocaleString('en-US'),468,690],
  ['人均排名','第'+g.perCapitaRank+'名',690,chartRight],
 ],'总量',g.usd/g.comparison.usd,g.comparison.name,g.year+' 现价美元 · 全球排名估算');
}
export function drawNationalArea(ctx:CanvasRenderingContext2D,a:NonNullable<CountryProfile['nationalArea']>){
 const area=a.areaKm2<1?'<1':Math.round(a.areaKm2).toLocaleString('en-US');
 drawMetrics(ctx,[
  ['领土面积（平方公里）',area,64,540],
  ['世界面积排名','第'+a.rank+'名',540,chartRight],
 ],'面积',a.areaKm2/a.comparison.areaKm2,a.comparison.name,'地图估算 · 共 '+a.sample+' 个样本');
}
function drawMetrics(ctx:CanvasRenderingContext2D,values:[string,string,number,number][],subject:string,ratio:number,peer:string,note:string){
 ctx.textAlign='center';
 for(const [label,value,left,right] of values){
  const mid=(left+right)/2;
  if(left>64){ctx.fillStyle='#b4976288';ctx.fillRect(left,38,1,87);}
  ctx.fillStyle='#684719';ctx.font=nomosFont(30,600);ctx.fillText(label,mid,53,right-left-12);
  ctx.fillStyle='#184b42';ctx.font=nomosFont(53,600);ctx.fillText(value,mid,105,right-left-27);
 }
 ctx.textAlign='left';ctx.fillStyle='#683f17';ctx.font=nomosFont(32,600);
 const amount=ratio<=1.2?Number((ratio*100).toPrecision(3))+'%':Number(ratio.toFixed(2))+'倍';
 const comparison=amount==='100%'?subject+'与'+peer+'相近':subject+'约为'+peer+'的'+amount;
 ctx.fillText(comparison,64,163,425);
 ctx.textAlign='right';ctx.fillStyle='#765934';ctx.font=nomosFont(25);
 ctx.fillText(note,chartRight,163,365);
}
const cityRankHeight=116;
export function drawCityChart(ctx:CanvasRenderingContext2D,stats:CityStats){
 ctx.save();
 if(stats.worldCount){
  const cities=stats.top.slice(0,3),slot=(chartRight-64)/cities.length;
  ctx.textAlign='center';
  cities.forEach(({name,worldRank},i)=>{
   const center=64+(i+.5)*slot;
   if(i){ctx.fillStyle='#b4976288';ctx.fillRect(64+i*slot,36,1,76);}
   ctx.fillStyle='#684719';ctx.font=nomosFont(32,600);
   ctx.fillText(name,center,49,slot-16);
   ctx.fillStyle='#184b42';ctx.font=nomosFont(43,600);
   ctx.fillText('世界第'+worldRank+'名',center,96,slot-20);
  });
  ctx.fillStyle='#b49762';ctx.fillRect(64,130,chartRight-64,1);
  ctx.textAlign='left';ctx.translate(0,cityRankHeight);
 }
 const gdpMode=stats.metric==='gdp'||(stats.metric===undefined&&stats.top[0]?.gdpUsd!==undefined);
 const {unit,bars}=gdpMode?cityGdpBars(stats.top):populationBars(stats.top);
 const title=gdpMode?`连续城区估算 GDP（${unit}）`:`连续城区人口（${unit}）`;
 const source=stats.worldCount?stats.year+' 估算 · 全球 '+stats.worldCount.toLocaleString('en-US')+' 个城区':'GHS-POP · '+stats.year+' 年估算';
 drawRankBars(ctx,title,source,bars);
 ctx.restore();
}
function cityGdpBars(top:CityStats['top']){
 const unit=(top[0]?.gdpUsd??0)>=1e8?1e8:1e4;
 const labelUnit=unit===1e8?'亿美元':'万美元';
 const bars=top.map(({name,gdpUsd})=>{
  const value=(gdpUsd??0)/unit;
  const label=unit===1e4?String(Math.max(1,Math.round(value))):value<.1?'<0.1':value>=100?Math.round(value).toLocaleString('en-US'):String(Number(value.toFixed(1)));
  return {name,value,label};
 });
 return {unit:labelUnit,bars};
}
function populationBars(top:{name:string;population:number}[]){
 const unit=top[0]?.population>=100000?10000:1;
 const bars=top.map(({name,population})=>{
  const value=population/unit;
  const label=unit===1?String(Math.max(1,Math.round(value))):value<.1?'<0.1':String(Number(value.toFixed(1)));
  return {name,value,label};
 });
 return {unit:unit===1?'人':'万人',bars};
}
function drawRiverChart(ctx:CanvasRenderingContext2D,rivers:CountryProfile['rivers'],chart:Extract<Chart,{rivers?:unknown}>){
 const international='#326e9a',domestic='#ad572d';
 ctx.fillStyle='#302d23';ctx.font=nomosFont(31,600);
 ctx.fillText(chart.estimated?'境内河长估算（公里）':'境内河长（公里）',64,38,456);
 if(chart.maxFlow){
  ctx.font=nomosFont(22);ctx.fillStyle='#765934';
  const flow=Number(chart.maxFlow.flowCms.toPrecision(3));
  ctx.fillText(`已匹配河段中年均流量最高 · ${chart.maxFlow.name} ${flow} m³/s（模型估算）`,64,66,chartRight-64);
 }
 ctx.font=nomosFont(25);
 for(const [i,label] of ['国际河流','国内河流'].entries()){
  const x=chartRight-298+i*164;
  ctx.fillStyle=i?domestic:international;ctx.fillRect(x,29,17,17);
  ctx.fillStyle='#272e29';ctx.fillText(label,x+23,38);
 }
 ctx.font=nomosFont(27);
 const start=114+Math.min(320,Math.max(...rivers.map(r=>ctx.measureText(r.name).width)));
 const span=chartRight-138-start;
 ctx.textAlign='right';
 rivers.forEach(({name,km,international:crosses},i)=>{
  const y=(chart.maxFlow?95:70)+i*32;
  ctx.fillStyle='#765934';ctx.font=nomosFont(23);ctx.fillText(String(i+1),81,y);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(27);ctx.fillText(name,start-16,y,start-114);
  ctx.fillStyle='#e4dfce';ctx.fillRect(start,y-9,span,18);
  ctx.fillStyle=crosses?international:domestic;
  ctx.fillRect(start,y-9,span*km/rivers[0].km,18);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(27,600);
  ctx.fillText(km<.1?'<0.1':String(Math.round(km*10)/10),chartRight,y,125);
 });
 ctx.textAlign='left';
}
function drawAreaChart(ctx:CanvasRenderingContext2D,chart:Extract<Chart,{shares:unknown}>){
 const {shares,title,source,credits}=chart;
 const summary='nationalArea' in chart&&chart.nationalArea;
 const height=chart.height-(summary?178:0);
 if(summary){
  drawNationalArea(ctx,summary);
  ctx.textAlign='left';
  if(!shares.length)return;
  ctx.fillStyle='#b49762';ctx.fillRect(64,190,chartRight-64,1);
  ctx.translate(0,178);
 }
 const cx=219,cy=151,r=115;
 let angle=-Math.PI/2;
 const color=(name:string,i:number)=>'ethnic' in chart?('color' in shares[i]&&shares[i].color)||ethnicPalette[i]:shareColors[name as keyof typeof shareColors];
 for(const [i,{name,percent}] of shares.entries()){
  if(!percent)continue;
  const end=angle+percent*Math.PI/50;
  ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,angle,end);ctx.closePath();
  ctx.fillStyle=color(name,i);ctx.fill();
  angle=end;
 }
 ctx.font=nomosFont(38,600);ctx.fillStyle='#302d23';ctx.fillText(title,395,57,212);
 ctx.font=nomosFont(26);ctx.fillStyle='#765934';ctx.textAlign='right';ctx.fillText(source,chartRight,57,242);
 if(credits){
  ctx.font=nomosFont(21);ctx.textAlign='center';
  credits.forEach((s,i)=>ctx.fillText(s,cx,287+i*25,308));
 }
 const gap=Math.min(45,(height-95)/Math.max(1,shares.length-1));
 const middle=(height+109)/2;
 shares.forEach(({name,percent},i)=>{
  const y=middle+(i-(shares.length-1)/2)*gap;
  ctx.fillStyle=color(name,i);ctx.fillRect(397,y-12,24,24);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(gap<40?30:35,percent===shares[0].percent?600:400);
  ctx.textAlign='left';ctx.fillText(name,441,y,276);
  ctx.textAlign='right';ctx.fillText(percent>0&&percent<.1?'<0.1%':percent.toFixed(1)+'%',chartRight,y,138);
 });
 ctx.textAlign='left';
}

const introHeight=320;
export function drawCountryIntro(ctx:CanvasRenderingContext2D,p:CountryProfile,flag?:HTMLImageElement){
 const width=panelWidth;
 panel(ctx,width,introHeight);
 const inset=28,fh=introHeight-2*inset,fw=fh*4/3;
 const textX=fw+2*inset,textWidth=width-inset-textX;
 if(flag)ctx.drawImage(flag,inset,inset,fw,fh);
 else{
  const stripe=(p.vertical?fw:fh)/p.stripes.length;
  p.stripes.forEach((ink,i)=>{
   ctx.fillStyle=ink;
   if(p.vertical)ctx.fillRect(inset+i*stripe,inset,stripe,fh);
   else ctx.fillRect(inset,inset+i*stripe,fw,stripe);
  });
 }
 ctx.strokeStyle='#48372655';ctx.lineWidth=1;ctx.strokeRect(inset+.5,inset+.5,fw-1,fh-1);
 ctx.fillStyle='#222a25';ctx.font=nomosFont(50,600);ctx.fillText(p.name,textX,56,textWidth);
 ctx.fillStyle='#765934';ctx.font=nomosFont(29);ctx.fillText(p.nativeName,textX,102,textWidth);
 ctx.fillStyle='#b49762';ctx.fillRect(textX,129,textWidth,1);
 const introFont=nomosFont(29);
 ctx.fillStyle='#32372e';ctx.font=introFont;
 const lines=p.introduction.flatMap(para=>wrapTextLines(ctx,para,textWidth,introFont,introFont));
 const spacing=lines.length<4?44:lines.length===4?38:Math.min(34,Math.floor(148/Math.max(1,lines.length-1)));
 const first=220-(lines.length-1)*spacing/2;
 lines.forEach((line,i)=>ctx.fillText(line,textX,first+i*spacing,textWidth));
}

// Fade each panel as a single image, keeping the flag, paper and text together.
const captionFontSize=36,captionMaxCardHeight=902;
function noteRenderer(p:CountryProfile,flag?:HTMLImageElement){
 const {width}=photoHudPanel,pad=44,textWidth=chartRight-64;
 const tallChart=(stage:Stage)=>(
  (stage==='population'&&p.nationalPopulation&&p.divisionStats?.top.length)||
  (stage==='economy'&&p.nationalGdp&&p.divisionStats?.economy?.top.length)||
  (stage==='cities'&&p.cityStats?.worldCount)||
  (stage==='terrain'&&p.nationalArea&&p.terrainShares?.length)
 );
 const paper=document.createElement('canvas');
 const ctx=paper.getContext('2d')!;
 const leadFont=nomosFont(captionFontSize,600),bodyFont=nomosFont(captionFontSize,400);
 const wrapped=Object.fromEntries(chapters.map(stage=>{
  const out:string[]=[];
  for(const para of p.chapters[stage]){
   const fontFirst=out.length===0?leadFont:bodyFont;
   out.push(...wrapTextLines(ctx,para,textWidth,fontFirst,bodyFont));
  }
  return [stage,out];
 })) as Record<typeof chapters[number],string[]>;
 const lineHeight=(stage:Stage,count:number)=>{
  const base=tallChart(stage)?44:48;
  const chartH=chapterChart(p,stage)?.height??0;
  const room=Math.max(160,captionMaxCardHeight-68-chartH);
  return Math.min(base,Math.max(36,Math.floor(room/Math.max(1,count))));
 };
 const chapterHeight=(stage:Stage,lines:string[])=>lines.length*lineHeight(stage,lines.length)+68+(chapterChart(p,stage)?.height??0);
 paper.width=width+2*pad;
 paper.height=Math.max(introHeight,...chapters.map(stage=>chapterHeight(stage,wrapped[stage])))+2*pad;
 // The introduction only moves and fades. Keep it separate so the lower
 // card can retain its last settled chapter across all camera positions.
 const intro=document.createElement('canvas');
 intro.width=paper.width;
 intro.height=introHeight+2*pad;
 const header=intro.getContext('2d')!;
 header.translate(pad,pad);
 drawCountryIntro(header,p,flag);
 let settledCard:{stage:Stage;height:number}|undefined;
 function begin(){
  ctx.clearRect(0,0,paper.width,paper.height);
  ctx.save();ctx.translate(pad,pad);
 }
 function place(out:CanvasRenderingContext2D,image:HTMLCanvasElement,y:number,alpha:number){
  out.save();out.globalAlpha=alpha;
  out.drawImage(image,margin-pad,y-pad);
  out.restore();
 }
 function title(stage:Exclude<Stage,'complete'>,y:number,alpha:number){
  ctx.save();ctx.globalAlpha=alpha;
  ctx.fillStyle='#302d23';ctx.font=nomosFont(52,600);
  ctx.textAlign='center';ctx.fillText(layerNames[stage],width/2,y);
  ctx.restore();
 }
 function paragraph(stage:Stage,lines:string[],alpha:number,offset:number){
  if(!alpha)return;
  ctx.save();ctx.globalAlpha=alpha;
  ctx.translate(0,offset);
  const chart=chapterChart(p,stage);
  if(chart){
   if('gdp' in chart)drawNationalGdp(ctx,chart.gdp,chart.regions);
   else if('cities' in chart)drawCityChart(ctx,chart.cities);
   else if('population' in chart)drawNationalPopulation(ctx,chart.population,chart.divisions);
   else if('diplomacy' in chart)drawDiplomaticChart(ctx,chart.diplomacy);
   else if('area' in chart)drawRankBars(ctx,'一级行政区面积（平方公里）','境内网格估算',
    chart.area.map(({name,areaKm2})=>({name,value:areaKm2,label:areaKm2<1?'<1':String(Math.round(areaKm2))})));
   else if('rivers' in chart)drawRiverChart(ctx,chart.rivers,chart);
   else {ctx.save();drawAreaChart(ctx,chart);ctx.restore();}
   ctx.fillStyle='#b49762';ctx.fillRect(64,chart.height+25,textWidth,1);
   ctx.translate(0,chart.height);
  }
  const step=lineHeight(stage,lines.length);
  lines.forEach((line,i)=>{
   ctx.font=i===0?leadFont:bodyFont;
   ctx.fillStyle=i===0?'#60441e':'#272e29';
   ctx.fillText(line,64,62+i*step,textWidth);
  });
  ctx.restore();
 }
 return (out:CanvasRenderingContext2D,f:ReturnType<typeof filmFrame>)=>{
  if(f.card)place(out,intro,145-20*(1-f.card),f.card);
  if(!f.noteOpacity)return;
  const settled=f.mode==='explain'&&f.resize===1&&f.previousOpacity===0&&f.textOpacity===1;
  if(settled&&settledCard?.stage===f.stage){
   place(out,paper,h-margin-settledCard.height+16*(1-f.noteOpacity),f.noteOpacity);
   return;
  }
  settledCard=undefined;
  begin();
  let height=110;
  if(f.mode==='peel'&&f.stage!=='complete'){
   panel(ctx,width,height);
   ctx.beginPath();ctx.rect(12,10,width-24,height-20);ctx.clip();
   if(f.previous!=='complete')title(f.previous,57-64*f.textOpacity,f.previousOpacity);
   title(f.stage,57+64*(1-f.textOpacity),f.textOpacity);
  }else{
   const before=f.previous==='blank'||f.previous==='complete'||f.previous==='polity'?null:wrapped[f.previous];
   const after=f.stage==='complete'||f.stage==='blank'||f.stage==='polity'?null:wrapped[f.stage];
   const oldHeight=before?chapterHeight(f.previous,before):height;
   const newHeight=after?chapterHeight(f.stage,after):oldHeight;
   height=oldHeight+(newHeight-oldHeight)*f.resize;
   panel(ctx,width,height);
   ctx.beginPath();ctx.rect(12,10,width-24,height-20);ctx.clip();
   ctx.save();ctx.globalAlpha=before?1:f.resize;
   ctx.fillStyle='#a17d40';ctx.fillRect(34,38,4,height-76);
   ctx.restore();
   if(before)paragraph(f.previous,before,f.previousOpacity,-14*(1-f.previousOpacity));
   else title('blank',57-14*(1-f.previousOpacity),f.previousOpacity);
   if(after)paragraph(f.stage,after,f.textOpacity,14*(1-f.textOpacity));
  }
  ctx.restore();
  if(settled)settledCard={stage:f.stage,height};
  place(out,paper,h-margin-height+16*(1-f.noteOpacity),f.noteOpacity);
 };
}

// Move a slanted edge through the projected country. At the political/economic switch,
// leave a narrow strip of bare administrative lines between the two fields.
const sweepSlope=.52;
function sweep(ctx:CanvasRenderingContext2D,outline:Path2D,from:number,to:number,
               next:HTMLCanvasElement,progress:number,reverse:boolean){
 if(progress<=0)return;
 if(progress>=1){ctx.drawImage(next,0,0);return;}
 const slope=sweepSlope;
 const edge=from+(to-from)*(reverse?1-progress:progress);
 const side=reverse?w:0;
 ctx.save();
 ctx.beginPath();ctx.moveTo(side,0);ctx.lineTo(edge,0);
 ctx.lineTo(edge-h*slope,h);ctx.lineTo(side,h);ctx.closePath();ctx.clip();
 ctx.drawImage(next,0,0);
 ctx.clip(outline,'evenodd');
 ctx.translate(edge,0);ctx.rotate(Math.atan(slope));
 const glow=ctx.createLinearGradient(0,0,reverse?42:-42,0);
 glow.addColorStop(0,'rgba(255,238,177,.92)');
 glow.addColorStop(.065,'rgba(255,230,163,.75)');
 glow.addColorStop(.09,'rgba(44,32,15,.26)');
 glow.addColorStop(1,'rgba(44,32,15,0)');
 ctx.fillStyle=glow;ctx.fillRect(-42,-100,84,h*1.4);
 ctx.restore();
}

const markerMinHeight=164,markerGap=48,markerDetailLineHeight=38,markerMaxWidth=860;
const markerNameFont=nomosFont(37,600),markerDetailFont=nomosFont(29);
const closingPunct=/^[，。、；：！？）》」』”’%.,;:!?)\]]$/;
export function wrapTextLines(ctx:CanvasRenderingContext2D,text:string,maxWidth:number,firstFont?:string,restFont?:string){
 const out:string[]=[],measure=(s:string)=>ctx.measureText(s)?.width??0;
 for(const seg of text.split(/\r?\n/)){
  const chars=Array.from(seg.trim());
  if(!chars.length)continue;
  let line='';
  const setFont=(first:boolean)=>{if(first&&firstFont)ctx.font=firstFont;else if(!first&&restFont)ctx.font=restFont;};
  setFont(out.length===0);
  if(!(maxWidth>0)||measure(chars.join(''))<=maxWidth){out.push(chars.join(''));continue;}
  for(const ch of chars){
   setFont(out.length===0);
   if(line&&measure(line+ch)>maxWidth&&!closingPunct.test(ch)){
    out.push(line);
    line=ch;
   }else line+=ch;
  }
  if(line)out.push(line);
 }
 return out;
}
export function markerLayout(ctx:CanvasRenderingContext2D,f:ReturnType<typeof filmFrame>,globe:GlobeCamera,pose:GlobeFrame){
 const focus=f.focus;
 if(!focus?.point||!focus.opacity||f.stage==='complete')return;
 // The card precedes the move. Only the map pin follows the projection:
 // an off-screen destination must never be drawn at a false location.
 const p=globe.projectLonLat(focus.point.lon*DEG,focus.point.lat*DEG,pose);
 const onMap=p.visible&&p.x>filmMapLeft&&p.x<w&&p.y>=0&&p.y<h;
 const title=layerNames[focus.layer]+'  '+(focus.index+1)+' / '+focus.count;
 const {name,detail}=focus.point;
 ctx.save();
 ctx.font=markerNameFont;
 const nameWidth=ctx.measureText(name)?.width??0;
 ctx.font=markerDetailFont;
 const detailLines=wrapTextLines(ctx,detail,markerMaxWidth-54);
 const detailWidth=Math.max(0,...detailLines.map(line=>ctx.measureText(line)?.width??0));
 const width=Math.min(markerMaxWidth,Math.max(230,Math.ceil(Math.max(nameWidth,detailWidth))+58));
 const height=markerMinHeight+Math.max(0,detailLines.length-1)*markerDetailLineHeight;
 ctx.restore();
 const left=Math.min((filmMapLeft+w)/2+62,w-40-width)-p.x;
 const top=h*.55-height-markerGap-p.y;
 return {p,title,width,height,name,detail,detailLines,opacity:focus.opacity,left,top,onMap};
}
function drawMarker(ctx:CanvasRenderingContext2D,marker:NonNullable<ReturnType<typeof markerLayout>>){
 const {p,title,width,height,name,detailLines,opacity,left,top,onMap}=marker;
 ctx.save();
 ctx.globalAlpha=opacity;
 ctx.translate(p.x,p.y);
 ctx.font=markerNameFont;
 ctx.shadowColor='rgba(10,18,14,.58)';ctx.shadowBlur=14;
 ctx.strokeStyle='#fff2c8';ctx.lineWidth=4;
 if(onMap){
  const x=Math.max(left+18,Math.min(left+width-18,0)),y=top+height;
  ctx.save();
  ctx.globalAlpha*=Math.max(0,Math.min(1,(340-Math.hypot(x,y))/200,-y/32));
  ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(x,y);ctx.stroke();
  ctx.restore();
 }
 ctx.fillStyle='#253b34';
 ctx.fillRect(left,top,width,height);
 ctx.shadowBlur=0;
 ctx.strokeStyle='#e5c481';ctx.lineWidth=2;ctx.strokeRect(left+1,top+1,width-2,height-2);
 ctx.textAlign='left';ctx.textBaseline='middle';
 ctx.fillStyle='#fff9e8';ctx.fillText(name,left+27,top+77,width-54);
 ctx.font=markerDetailFont;ctx.fillStyle='#e2ece2';
 detailLines.forEach((line,i)=>ctx.fillText(line,left+27,top+126+i*markerDetailLineHeight,width-54));
 ctx.font=nomosFont(24);ctx.fillStyle='#efd398';ctx.fillText(title,left+27,top+30);
 if(onMap&&!(left<0&&left+width>0&&top<0&&top+height>0)){
  ctx.beginPath();ctx.arc(0,0,19,0,Math.PI*2);
  ctx.fillStyle='#9b3925';ctx.fill();ctx.strokeStyle='#fff4d0';ctx.lineWidth=5;ctx.stroke();
  ctx.beginPath();ctx.arc(0,0,7,0,Math.PI*2);
  ctx.fillStyle='#fff4d0';ctx.fill();
 }
 ctx.restore();
}

function referenceJpeg(source:HTMLCanvasElement,preview=false){
  if(!preview)return source.toDataURL('image/jpeg',.95).split(',')[1];
  const small=document.createElement('canvas');
  small.width=1280;small.height=720;
  const context=small.getContext('2d')!;
  context.imageSmoothingQuality='high';
  context.drawImage(source,0,0,small.width,small.height);
  return small.toDataURL('image/jpeg',.86).split(',')[1];
}

async function prepare(map:NomosMap,scene:PhotoFilmScene,signal:AbortSignal,only?:'diplomacy'){
 const {rings,displayQuality,profile}=scene;
 const {gpu,cities,state,globe}=map.renderer;
 let ink:CanvasRenderingContext2D|undefined;
 let lineFrame:typeof state|undefined;
 // Re-use the exact frame's line coverage. Isolate administrative strokes
 // from water before applying border ink to the subject.
 function borderInk(){
  if(!lineFrame?.borders)return;
  const lines=map.renderer.getRecordLines();
  lines.draw(map.renderer.camera,{...lineFrame,waterOverlay:false},[w,h]);
  const source=lines.canvas;
  ink??=surface();
  ink.save();
  ink.clearRect(0,0,w,h);
  ink.drawImage(source,0,0,w,h);
  ink.globalCompositeOperation='source-in';
  ink.fillStyle='#48200f';
  ink.fillRect(0,0,w,h);
  ink.restore();
  return ink.canvas;
 }
 state.countryPaintMap=photoMap(scene.photoEdits,filmOwnerNames(scene,state.polityLanguage));
 if(!gpu)throw Error('视频需要 WebGL2 地图渲染');
 const logo=new Image();logo.src='/logo.svg';
 const flag=profile?.flagImage?new Image():undefined;
 if(flag)flag.src=profile!.flagImage!;
 await Promise.all([logo.decode(),document.fonts.ready,flag?.decode()]);
 const camera=filmCamera(rings);
 // Build the settled outline before choosing sunlight. Projection does not
 // depend on lighting, and the film camera stays north-up for these layers.
 const projection=new GlobeCamera();
 projection.pitch=0;
 projection.syncFromMercator(camera);
 const layout=projection.frame(w,h);
 const regions=photoOwnership(scene.photoEdits??[]).regions;
 // Let the same region worker build the edited border index for the
 // overview and later moving windows, before the first mask is ready.
 if(profile&&!only&&state.countryPaintMap&&state.exportMode&&state.deterministicFields){
  const lines=map.renderer.getRecordLines();
  lines.prefetchBorderFrame?.(layout,{...state,width:w,height:h,displayQuality,
   projection:'globe',regionFill:true,paintCountries:map.renderer.packedCountries?.data.countries},signal);
 }
 const editMask=regions.length?surface():undefined;
 type Ring=PhotoFilmScene['rings'][number];
 // Different ownership edits can carry separate copies of the same polygon.
 // Compare every coordinate once. Only geometry is shared, never paint order.
 const shapes=new Map<string,{rings:Ring[];units:Float64Array[]}[]>();
 function pack(polygon:Ring[]){
  const key=polygon.map(r=>r.length+':'+r[0]).join('/');
  const bucket=shapes.get(key)??[];
  const match=bucket.find(s=>s.rings.length===polygon.length&&polygon.every((ring,j)=>
   ring.length===s.rings[j].length&&ring.every(([x,y],i)=>x===s.rings[j][i][0]&&y===s.rings[j][i][1])));
  if(match)return match.units;
  const units=polygon.map(ring=>{
   const data=new Float64Array(ring.length*3);
   for(let i=0;i<ring.length;i++){
    const ll=mercatorToLonLat(ring[i][0],ring[i][1]);
    data.set(lonLatToUnit(ll.lon,ll.lat),i*3);
   }
   return data;
  });
  bucket.push({rings:polygon,units});shapes.set(key,bucket);
  return units;
 }
 const baseUnits=pack(rings.slice(0,scene.baseRings??rings.length));
 const edits=regions.map(edit=>({include:edit.destination===scene.subjectId,polygons:edit.geometry.map(pack)}));
 shapes.clear();
 const geometry={base:baseUnits,edits};
 const editedBorder:PhotoFilmScene['rings'][number]=[];
 let from=Infinity,to=-Infinity;
 function projectCountry(frame:GlobeFrame){
  const overview=frame===layout;
  const outline=new Path2D();
  function project(vectors:Float64Array,path:Path2D,required:boolean){
   if(!overview)return appendGlobeFill(path,vectors,frame);
   for(let i=0;i<vectors.length;i+=3){
    const p=projectUnit([vectors[i],vectors[i+1],vectors[i+2]],frame);
    if(!p.visible&&required)throw Error('国土超出球面镜头');
    const offset=p.x+p.y*sweepSlope;
    if(required){from=Math.min(from,offset);to=Math.max(to,offset);}
    if(i)path.lineTo(p.x,p.y);else path.moveTo(p.x,p.y);
   }
   // Canvas fill and clip close each subpath implicitly. Keep an explicit
   // closure for the overview, which also supplies the sweep geometry.
   path.closePath();
  }
  for(const ring of baseUnits)project(ring,outline,true);
  // Resolve overlapping edits in order, including regions given away by the subject.
  if(editMask){
   const mask=editMask;
   mask.globalCompositeOperation='source-over';mask.clearRect(0,0,w,h);mask.fill(outline,'evenodd');
   for(const {include,polygons} of edits){
    mask.globalCompositeOperation=include?'source-over':'destination-out';
    for(const polygon of polygons){
     const path=new Path2D();
     for(const ring of polygon)project(ring,path,include);
     mask.fill(path,'evenodd');
    }
   }
  }
  return outline;
 }
 function countryOutline(frame:GlobeFrame){
  const overview=frame===layout;
  let outline=projectCountry(frame);
  if(editMask){
   const pixels=editMask.getImageData(0,0,w,h).data;
   outline=new Path2D();
   let area=0;
   for(let y=0;y<h;y++){
    let start=-1;
    for(let x=0;x<=w;x++){
     if(x<w&&pixels[4*(y*w+x)+3]>=128){if(start<0)start=x;}
     else if(start>=0){
      outline.rect(start,y,x-start,1);
      // Use the final mask, so ceded territory cannot shift the light.
      if(overview)for(const edge of [start,x]){
       const point=projection.unproject(edge,y+.5,layout);
       if(point.hit)editedBorder.push([point.x,point.y]);
      }
      area+=x-start;
      start=-1;
     }
    }
   }
   if(!area&&overview)throw Error('当前国家没有可见领土');
  }
  return outline;
 }
 const outline=countryOutline(layout);

 const view={width:w,height:h,projection:'globe' as const,displayQuality,
  globeLighting:'solar' as const,sunLon:filmSunLongitude(regions.length?editedBorder:rings.flat()),
  historyDate:null,contourDetail:true,highlightCountry:null,soloHighlight:false};
 const settled={camera,pitch:0,bearing:0};
 const regional=diplomaticCamera(scene,camera);
 const relations=profile?.diplomacy??scene.diplomacyReference;
 const palette=scene.diplomacyMap&&diplomaticPalette(scene.diplomacyMap,scene.subjectId!,relations);
 async function render(layers:ReturnType<typeof filmLayers>,shot=settled,stage:Stage='complete',measured?:GlobeFrame){
  const diplomatic=stage==='diplomacy';
  signal.throwIfAborted();
  const removeMeter=map.prepareFrame(frame=>{
   if(frame.globeFrame)meterShot(frame.globeFrame,measured);
   // Edits still supply border ownership on the unpainted subject pass.
   frame.externalTerritories=!layers.regionFill;
   // Unpainted chapters still own their province labels. Core chooses the
   // visible tier from this pass's actual camera, layers and date.
   frame.administrativeLabels=layers.regionFill||layers.borders;
   if(frame.blend)frame.blend=chapterBlend(frame.blend,stage);
   lineFrame=stage==='divisions'?frame:undefined;
   if(diplomatic)Object.assign(frame,{countryOverrides:palette});
  });
  // Bearing lives on the globe itself, outside renderFrame's view settings.
  const previousBearing=globe.bearing;
  try{
   globe.bearing=shot.bearing*DEG;
   const frame=await map.renderFrame({...view,globeLighting:diplomatic||layers.ethnicity||layers.population?'studio':view.globeLighting,camera:shot.camera,globePitch:shot.pitch,
    layers});
   for(const field of ['population','building'] as const)if(layers[field]&&!gpu.demographics.sample(field,0,0))throw Error('未载入专题场 '+field);
   if(layers.ethnicity&&!gpu.demographics.regions)throw Error('未载入民族分布场');
   if(layers.ethnicity&&scene.usCensus&&!gpu.demographics.usCensus)throw Error('未载入美国普查小区地图');
   if(!gpu.globalReady||gpu.error||gpu.paletteError||gpu.gl.isContextLost())throw Error(gpu.error||gpu.paletteError||'地图渲染未就绪');
   return frame;
  }finally{globe.bearing=previousBearing;removeMeter();}
 }

 if(only==='diplomacy'){
  const target=surface();
  await diplomaticFrame(target,{...settled,camera:regional,bearing:diplomaticBearing});
  return {cityLabels:[] as FilmCity[],renderAt:async()=>{throw Error('当前只载入了外交参考图');},
   reference:(_stage:Stage,preview=false)=>referenceJpeg(target.canvas,preview)};
 }

 // The two passes share the same pose and the edited outline. A transparent
 // subject colour alone would reveal former owners under transferred regions.
 const standard=filmLayers('complete');
 const surrounding=filmBackdropLayers();
 const output=await render(standard);
 const pose=projection.frame(w,h,view.globeLighting,view.sunLon);
 meterShot(pose);
 // Draw labels last so text crossing the mask edge stays intact. Both sets share one globe pose.
 const allLabels=surface(),foreignLabels=surface();
 const cityState={...state,cities:true,globeFrame:pose,exportMode:true,liveComposite:false,regionInteracting:false};
 cities.draw(allLabels,camera,cityState);
 const inside=(city:{x:number;y:number})=>{
  const p=globe.projectMercator(city.x,city.y,pose);
  return p.visible&&foreignLabels.isPointInPath(outline,p.x,p.y,'evenodd');
 };
 function highlightCities(stamps:CityStamp[]){
  for(const stamp of stamps){
   if(!inside(stamp))continue;
   const {canvas,w,h,anchorX,anchorY}=stamp.sprite;
   const size=1.32;
   stamp.sprite={canvas,w:w*size,h:h*size,anchorX:anchorX*size,anchorY:anchorY*size};
   stamp.alpha=Math.min(1,stamp.alpha*1.55);
  }
  return stamps;
 }
 const highlighted=cities.surface?highlightCities(cities.snapshotStamps()):undefined;
 // Read the settled label layout before the foreign-only pass replaces it.
 const cityLabels:FilmCity[]=[];
 if(!profile){
  for(const {city} of cities.lastScreenBoxes){
   const name=city.zhName||city.name;
   if(!name||!inside(city))continue;
   const {lon,lat}=mercatorToLonLat(city.x,city.y);
   cityLabels.push({name,lon:+(lon/DEG).toFixed(4),lat:+(lat/DEG).toFixed(4)});
   if(cityLabels.length===24)break;
  }
 }
 cities.draw(foreignLabels,camera,cityState,{domain:outline,opacity:[0,1],group:city=>inside(city)?0:1});
 const base=surface();
 base.drawImage(await render(surrounding),0,0);
 function snapshot(source:CanvasImageSource,stage:Stage){
  const ctx=surface();
  ctx.drawImage(base.canvas,0,0);
  drawSubject(ctx,outline,source,stage,borderInk());
  if(stage==='cities'&&highlighted)cities.drawStamps(ctx,highlighted,camera,pose);
  else ctx.drawImage(filmLayers(stage).cities?allLabels.canvas:foreignLabels.canvas,0,0);
  return ctx.canvas;
 }

 const layers={} as Record<Stage,HTMLCanvasElement>;
 async function diplomaticFrame(target:CanvasRenderingContext2D,shot:typeof settled){
  const source=await render(filmLayers('diplomacy'),shot,'diplomacy');
  if(source!==target.canvas)target.drawImage(source,0,0);
  diplomaticLabels(target,shot);
 }
 function diplomaticLabels(target:CanvasRenderingContext2D,shot:typeof settled,marker?:Pin){
  if(scene.diplomacyMap){
   projection.bearing=shot.bearing*DEG;
   projection.syncFromMercator(shot.camera);
   const local=projection.frame(w,h,view.globeLighting,view.sunLon);
   drawNeighbors(target,projection,local,scene.diplomacyMap,relations,marker&&{
    left:marker.left+marker.p.x-10,right:marker.left+marker.p.x+marker.width+10,
    top:marker.top+marker.p.y-10,bottom:marker.top+marker.p.y+marker.height+10,
    x:marker.onMap?marker.p.x:marker.left+marker.p.x,y:marker.onMap?marker.p.y:marker.top+marker.p.y+marker.height,opacity:marker.opacity
   });
  }
  if(marker)drawMarker(target,marker);
 }
 for(const stage of stages){
  if(stage==='complete')continue;
  if(stage==='diplomacy'){
   const target=surface();
   await diplomaticFrame(target,{...settled,camera:regional,bearing:diplomaticBearing});
   layers[stage]=target.canvas;
   continue;
  }
  const flags=filmLayers(stage);
  const source=await render({...flags,cities:false},settled,stage);
  layers[stage]=snapshot(source,stage);
  if(flags.ethnicity){
   const ethnic=layers[stage].getContext('2d')!;
   // Archived scenes predate the HEG anchors. Use the same projected mask
   // as the film, without altering the original scene on disk.
   if(!scene.usCensus&&!scene.ethnicContext){
    for(const r of scene.ethnicRegions??[])r.name=settlementName(r);
    scene.ethnicContext=selectContext(gpu.demographics.regions??[],(lon,lat)=>{
     const p=projection.projectLonLat(lon*DEG,lat*DEG,pose);
     return p.visible&&ethnic.isPointInPath(outline,p.x,p.y,'evenodd');
    });
   }
   if(profile?.ethnicity)colorEthnicChart(profile.ethnicity,scene);
   drawEthnicity(ethnic,scene,projection,pose,outline);
  }
 }
 // All clipped snapshots now have their own city pass. Reuse the painted
 // backdrop for both ends of the film without redrawing the labels twice.
 base.drawImage(allLabels.canvas,0,0);
 layers.complete=base.canvas;
 const domestic=surface();
 if(profile)await diplomaticFrame(domestic,settled);
 const ctx=output.getContext('2d')!;
 const drawNotes=profile?noteRenderer(profile,flag):undefined;
 const timeline=profile?filmTimeline(profile.markers):undefined;
 const shotAt=timeline?filmTrack(camera,timeline,regional,profile?.nationalArea?.areaKm2):undefined;
 const forecastCamera=new GlobeCamera();
 function predictedFrame(shot:typeof settled){
  forecastCamera.pitch=shot.pitch*DEG;
  forecastCamera.bearing=shot.bearing*DEG;
  forecastCamera.syncFromMercator(shot.camera);
  return forecastCamera.frame(w,h);
 }
 // Only the silhouettes run ahead. The map, labels, composer and encoder
 // remain on one sequential timeline. Each slot holds at most one bitmap.
 const masks=editMask?[maskRenderer(geometry,signal),maskRenderer(geometry,signal)]:[];
 type MaskSlot={shot:typeof settled;task:Promise<ImageBitmap|undefined>};
 let upcoming:MaskSlot|undefined;
 signal.addEventListener('abort',()=>{
  upcoming?.task.then(image=>image?.close());
  upcoming=undefined;
 },{once:true});
 function maskAt(time:number,shot:typeof settled,local:GlobeFrame){
  const index=Math.round(time*photoFilm.fps);
  const expected=upcoming;
  const hit=expected&&expected.shot.camera===shot.camera&&expected.shot.pitch===shot.pitch&&expected.shot.bearing===shot.bearing;
  if(!hit)expected?.task.then(image=>image?.close());
  upcoming=undefined;
  const task=hit?expected.task:masks[index%2](local);
  const at=(index+1)/photoFilm.fps;
  if(shotAt&&timeline&&at<timeline.duration){
   const next=shotAt(at);
   if(next.camera!==shot.camera&&next.camera!==camera&&next.camera!==regional){
    const pending=masks[(index+1)%2](predictedFrame(next));
    if(pending)upcoming={shot:next,task:pending};
   }
  }
  return task;
 }
 const backdrop=surface();
 // All snapshots have copied foreignLabels. Use it for label layout so
 // sampling a new tick never erases the map held in backdrop.
 const labelScratch=foreignLabels;
 let held: {stage:Stage;shot:typeof settled;boundary?:Path2D}|undefined;
 // Workers render interleaved frames and can seek backwards. Resolve collisions
 // at fixed quarter-second poses, never relative to the last frame rendered.
 const sampleCamera=new GlobeCamera(),layouts=new Map<string,CityStamp[]>();
 const foreign={domain:outline,opacity:[0,1] as [number,number],group:(city:{x:number;y:number}):0|1=>inside(city)?0:1};
 function sampleLabels(tick:number,showAll:boolean){
  const key=tick+':'+showAll;
  const cached=layouts.get(key);
  if(cached)return cached;
  const shot=shotAt!(tick/4);
  sampleCamera.pitch=shot.pitch*DEG;
  sampleCamera.bearing=shot.bearing*DEG;
  sampleCamera.syncFromMercator(shot.camera);
  const f=sampleCamera.frame(w,h,view.globeLighting,view.sunLon);
  meterShot(f);
  labelScratch.clearRect(0,0,w,h);
  cities.draw(labelScratch,shot.camera,{...cityState,globe:sampleCamera,globeFrame:f},showAll?undefined:foreign);
  const stamps=cities.snapshotStamps();
  if(layouts.size>=6)layouts.delete(layouts.keys().next().value!);
  layouts.set(key,stamps);
  return stamps;
 }
 function movingLabels(time:number,shot:typeof settled,local:GlobeFrame,stage:Stage,marker?:Pin){
  const showAll=filmLayers(stage).cities;
  if(!cities.surface){
   cities.draw(ctx,shot.camera,{...cityState,globeFrame:local},showAll?undefined:foreign);
   return;
  }
  const tick=Math.floor(time*4);
  const stamps=mixStamps(sampleLabels(tick,showAll),sampleLabels(tick+1,showAll),time*4-tick);
  if(stage==='cities')highlightCities(stamps);
  if(marker&&showAll)for(const stamp of stamps){
   const p=projection.projectMercator(stamp.x,stamp.y,local);
   const x=p.x-marker.p.x,y=p.y-marker.p.y;
   const pin=Math.max(Math.abs(x)-150,Math.abs(y)-60);
   const title=Math.max(marker.left-155-x,x-marker.left-marker.width-45,marker.top-35-y,y-marker.top-marker.height-35);
   const gap=Math.max(0,Math.min(1,Math.min(pin,title)/70));
   stamp.alpha*=1-marker.opacity*(1-gap*gap*(3-2*gap));
  }
  cities.drawStamps(ctx,stamps,shot.camera,local);
 }
 async function renderFocus(time:number,frame:ReturnType<typeof filmFrame>,shot:typeof settled){
  projection.pitch=shot.pitch*DEG;
  projection.bearing=shot.bearing*DEG;
  projection.syncFromMercator(shot.camera);
  const local=projection.frame(w,h,view.globeLighting,view.sunLon);
  meterShot(local);
  const marker=markerLayout(ctx,frame,projection,local);
  if(frame.stage==='complete'){
   await render(surrounding,shot,'complete',local);
   movingLabels(time,shot,local,frame.stage);
   return;
  }
  const flags=filmLayers(frame.stage);
  // filmTrack shares immutable cameras only at exact stops. Each worker
  // keeps one clean map, never a marker, label fade or HUD from a prior time.
  if(!held||held.stage!==frame.stage||held.shot.camera!==shot.camera||
     held.shot.pitch!==shot.pitch||held.shot.bearing!==shot.bearing){
   held=undefined;
   backdrop.clearRect(0,0,w,h);
   if(frame.stage==='diplomacy'){
    backdrop.drawImage(await render(flags,shot,frame.stage),0,0);
    held={stage:frame.stage,shot};
   }else{
    // Start the window reads before projecting the silhouette. Only ethnic
    // labels need a CPU path for point-in-polygon tests on moving shots.
    const background=render(surrounding,shot,'complete',local);
    const mask=flags.ethnicity?undefined:editMask;
    const boundary=mask?undefined:countryOutline(local);
    const maskTask=mask&&maskAt(time,shot,local);
    backdrop.drawImage(await background,0,0);
    // The surrounding pass has selected this frame's exact border window.
    // Overlap the next window with subject rendering and frame readback.
    prefetchWindows(time);
    const source=await render({...flags,cities:false},shot,frame.stage,local);
    const strokes=borderInk();
    if(mask){
     const image=await maskTask;
     if(image){
      mask.globalCompositeOperation='copy';
      try{mask.drawImage(image,0,0);}finally{image.close();}
     }else paintMask(mask,geometry,local);
     // Preserve the original antialiased edges instead of reading back an
     // entire frame to threshold alpha and rebuild scanlines in JavaScript.
     mask.save();
     mask.globalCompositeOperation='source-in';
     mask.filter=subjectFilters[frame.stage]??'none';
     mask.drawImage(source,0,0);
     if(strokes){
      mask.filter='none';
      mask.globalCompositeOperation='source-atop';
      mask.drawImage(strokes,0,0);
     }
     mask.restore();
     backdrop.drawImage(mask.canvas,0,0);
    }else drawSubject(backdrop,boundary!,source,frame.stage,strokes);
    held={stage:frame.stage,shot,boundary};
   }
  }
  ctx.drawImage(backdrop.canvas,0,0);
  if(frame.stage==='diplomacy')return diplomaticLabels(ctx,shot,marker);
  movingLabels(time,shot,local,frame.stage,marker);
  if(flags.ethnicity)drawEthnicity(ctx,scene,projection,local,held.boundary!,marker);
  if(marker)drawMarker(ctx,marker);
 }
 let previousFrame=-1;
 function prefetchWindows(time:number){
  const index=Math.round(time*photoFilm.fps),step=previousFrame<0?1:index-previousFrame;
  if(!step)return;
  previousFrame=index;
  if(!shotAt||!timeline||step<1||step>3||!state.countryPaintMap)return;
  const lines=map.renderer.getRecordLines();
  if(!lines.prefetchBorderFrame)return;
  const viewState={...state,...view,regionFill:true,waterOverlay:true,paintCountries:map.renderer.packedCountries?.data.countries};
  // The stride is a hint only. A seek, a different lane or a layer switch
  // always renders the actual frame and the engine checks the full query.
  let borderReady=false;
  for(let ahead=step;ahead<=48;ahead+=step){
   const waterCheck=ahead===step||ahead===step*4||ahead===12||ahead===24;
   if(borderReady&&ahead>24)break;
   if(borderReady&&!waterCheck)continue;
   const at=(index+ahead)/photoFilm.fps;
   if(at>=timeline.duration)break;
   const next=shotAt(at);
   if(next.camera===camera||next.camera===regional)continue;
   const future=predictedFrame(next);
   if(ahead===12)gpu.prefetchFieldFrame?.(future,{...viewState,heightOverlay:true,landscapeOverlay:true},signal);
   if(!borderReady)borderReady=lines.prefetchBorderFrame(future,viewState,signal);
   if(waterCheck)lines.prefetchWaterFrame?.(future,viewState,signal,ahead===12);
  }
 }
 async function renderAt(time:number){
  signal.throwIfAborted();
  if(!drawNotes||!profile||!timeline||!shotAt)throw Error('缺少视频介绍');
  const frame=filmFrame(time,timeline);
  if(previousFrame<0)prefetchWindows(time);
  const shot=shotAt(time);
  // Keep the thematic layer visible on the return after the last label fades.
  if(frame.diplomaticShot&&shot.camera!==camera){
   if(shot.camera===regional&&!frame.focus?.opacity)ctx.drawImage(layers.diplomacy,0,0);
   else await renderFocus(time,{...frame,stage:'diplomacy'},shot);
  }else if(frame.mode==='explain'&&!frame.diplomaticShot&&(shot.camera!==camera||frame.focus?.opacity)){
   await renderFocus(time,frame,shot);
  }else if(frame.blend<1&&(frame.stage==='diplomacy'||frame.previous==='diplomacy')){
   // Fade at the domestic scale, without dissolving between different projections.
   ctx.drawImage(frame.previous==='diplomacy'?domestic.canvas:layers[frame.previous],0,0);
   ctx.save();ctx.globalAlpha=frame.blend;ctx.drawImage(frame.stage==='diplomacy'?domestic.canvas:layers[frame.stage],0,0);ctx.restore();
  }else if(shot.camera!==camera&&frame.mode!=='explain'){
   await renderFocus(time,{...frame,stage:'complete'},shot);
  }else if(frame.blend===1){
   ctx.drawImage(frame.stage==='diplomacy'?domestic.canvas:layers[frame.stage],0,0);
  }else{
   ctx.drawImage(layers[frame.previous],0,0);
   const reverse=frame.mode!=='peel';
   sweep(ctx,outline,from,to,layers[frame.stage],frame.blend,reverse);
  }
  drawNotes(ctx,frame);
  const hudCamera=shot.camera;
  const {x,y,scale}=hudCamera;
  const ground=hudGroundScale(scale,mercatorToLonLat(x,y).lat);
  drawMapHud(ctx,hudCamera,w,frame.hudTime,0,ground,profile.name,logo,photoHudPanel);
  prefetchWindows(time);
 }
 return {renderAt,cityLabels,reference(stage:Stage,preview=false){
  if(!stages.includes(stage)||stage==='blank')throw Error('无效的参考图层');
  return referenceJpeg(layers[stage],preview);
 }};
}

export function photoFilmRenderer(map:NomosMap,signal:AbortSignal,apiBase:string){
 let draw:Awaited<ReturnType<typeof prepare>>|undefined;
 return {
  async load(scene:PhotoFilmScene,only?:'diplomacy'){
   applyPhotoCities(map,await loadPhotoCities(map,null,signal),scene.photoEdits,scene.subjectId,scene.capital);
   draw=await prepare(map,scene,signal,only);return draw.cityLabels;
  },
  renderAt(time:number){
   if(!draw)throw Error('请先加载国家视频');
   return draw.renderAt(time);
  },
  reference(stage:Stage,preview=false){
   if(!draw)throw Error('请先加载国家地图');
   return draw.reference(stage,preview);
  },
 };
}
