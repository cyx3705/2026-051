import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/nomos-map.js';
import {DEG,GlobeCamera,GlobeEyeAdaptation,mercatorToLonLat,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {drawMapHud,hudGroundScale} from '../../../2026-052-NomosCore/b-code-图引擎/src/map-hud.js';
import {nomosFont} from '../../../2026-052-NomosCore/b-code-图引擎/src/dom.js';
import {photoMap} from './photo-map.js';
import {photoOwnership} from '../contracts/country-photo.js';
import {photoFilm,stages,chapters,filmLayers,layerNames,filmCamera,filmTimeline,filmFrame,filmTrack,filmSunLongitude,type PhotoFilmScene,type FilmCity,type CountryProfile,type Stage} from '../contracts/photo-video.js';

const {width:w,height:h}=photoFilm;
// Match the viewer's settled exposure at each pose, independent of render order and speed.
function meterShot(pose:GlobeFrame){
 new GlobeEyeAdaptation().update(pose,0);
}
function surface(){
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 return canvas.getContext('2d')!;
}

const margin=Math.round(28*w/1920);
export const photoHudPanel={x:margin,y:Math.round(26*w/1920),width:708,paint:panel};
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
function drawEthnicity(ctx:CanvasRenderingContext2D,scene:PhotoFilmScene,globe:GlobeCamera,pose:GlobeFrame,outline:Path2D,pin?:Pin){
 const chart=scene.profile?.ethnicity??scene.usCensus,areas=scene.ethnicRegions??[];
 const groups=chart?.groups??areas.map(a=>({name:a.name,regionIds:[a.id],lon:a.lon,lat:a.lat}));
 const unclassified=chart?.basis==='undivided';
 const project=(lon:number,lat:number)=>globe.projectLonLat(lon*DEG,lat*DEG,pose);
 ctx.save();
 ctx.clip(outline,'evenodd');
 if(unclassified){
  ctx.fillStyle=ethnicPalette[0]+'65';ctx.fillRect(0,0,w,h);
 }
 const labels:{text:string;color:string;x:number;y:number}[]=[];
 for(const [i,group] of groups.entries()){
  const color=('color' in group&&group.color)||ethnicPalette[i%ethnicPalette.length];
  const regions=areas.filter(a=>group.regionIds?.includes(a.id));
  ctx.fillStyle=color+'94';ctx.strokeStyle=color;ctx.lineWidth=2;
  for(const region of regions)for(const {rings} of region.parts){
   const path=new Path2D();
   for(const ring of rings){
    for(const [j,[lon,lat]] of ring.entries()){
     const p=project(lon,lat);
     if(!j)path.moveTo(p.x,p.y);else path.lineTo(p.x,p.y);
    }
    path.closePath();
   }
   ctx.fill(path,'evenodd');ctx.stroke(path);
  }
  const lon=group.lon??regions[0]?.lon,lat=group.lat??regions[0]?.lat;
  if(lon===undefined||lat===undefined)continue;
  const p=project(lon,lat);
  if(p.visible&&p.x>=0&&p.x<w&&p.y>=0&&p.y<h)labels.push({text:group.name,color,x:p.x,y:p.y});
 }
 ctx.restore();
 ctx.save();
 ctx.font=nomosFont(32,600);ctx.textAlign='center';ctx.textBaseline='middle';
 const boxes:number[][]=[];
 if(pin){
  const {p,left,top,width}=pin;
  boxes.push([p.x+left-10,p.y+top-10,p.x+left+width+10,p.y+top+markerHeight+10],[p.x-25,p.y-25,p.x+25,p.y+25]);
 }
 for(const {x,y,text,color} of labels){
  const half=Math.min(140,ctx.measureText(text).width/2)+18;
  const cx=Math.max((chart?770:24)+half,Math.min(w-half-24,x));
  for(const dy of [-46,46,-108,108,-170,170]){
   const cy=y+dy;
   if(cy<32||cy>h-32||boxes.some(([l,t,r,b])=>cx+half>l&&cx-half<r&&cy+26>t&&cy-26<b))continue;
   boxes.push([cx-half-6,cy-28,cx+half+6,cy+28]);
   ctx.strokeStyle='#fff5d6';ctx.lineWidth=3;
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,cy);ctx.stroke();
   ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,8,0,2*Math.PI);ctx.fill();ctx.stroke();
   ctx.fillStyle='#192c2bed';ctx.fillRect(cx-half,cy-24,half*2,48);
   ctx.fillStyle=color;ctx.fillRect(cx-half,cy-24,8,48);
   ctx.fillStyle='#fff9e8';ctx.fillText(text,cx+4,cy,half*2-22);
   break;
  }
 }
 ctx.restore();
}
function chapterChart(p:CountryProfile,stage:Stage){
 if(stage==='ethnicity'&&p.ethnicity){
  const {basis,year,groups,censusScope}=p.ethnicity;
  if(censusScope)return {shares:groups,height:363,title:'种族与族裔',source:'美人口普查局 2020',
   credits:[censusScope==='美国相连48州及华盛顿特区'?'相连48州及华盛顿特区':censusScope,'小区人数最多类','西语裔单列','其余均为非西语裔'],ethnic:true};
  const source=basis==='fiction'?'架空设定':basis==='un'?'UN · '+year:'官方 · '+year;
  const credits=basis==='undivided'?['官方未细分民族','全国人口合计']:groups.some(g=>g.regionIds?.length)
   ?['聚居范围示意','GeoEPR 2023','CC BY-NC-SA 4.0']:['代表地点示意'];
  return {shares:groups,height:340,title:basis==='undivided'?'人口统计':'民族占比',source,credits,ethnic:true};
 }
 if(stage==='divisions'&&p.divisionStats?.top.length)return {population:p.divisionStats,title:'一级行政区人口',height:54+34*p.divisionStats.top.length};
 if(stage==='cities'&&p.cityStats?.top.length)return {population:p.cityStats,title:'连续城区人口',height:54+34*p.cityStats.top.length};
 if(stage==='economy'&&p.divisionStats?.economy?.top.length){
  const {top}=p.divisionStats.economy;
  return {economic:top,height:54+34*top.length};
 }
 if(stage==='water'&&p.rivers?.length)return {rivers:p.rivers,maxFlow:p.maxFlow,estimated:p.riverEstimated===true,height:50+32*p.rivers.length+(p.maxFlow?24:0)};
 if(stage==='terrain'&&p.terrainShares)return {shares:p.terrainShares,height:264,title:'地形占比',source:'高度场估算'};
 if(stage==='landscape'&&p.landscapeShares)return {
  shares:p.landscapeShares,height:340,title:'景观占比',source:'2024 遥感估算',
  credits:['Sentinel-2 · CC BY 4.0','Impact Observatory','Microsoft · Esri'],
 };
}
type Chart=NonNullable<ReturnType<typeof chapterChart>>;
type RankBar={name:string;value:number;label:string};
function drawRankBars(ctx:CanvasRenderingContext2D,title:string,source:string,top:RankBar[]){
 ctx.fillStyle='#302d23';ctx.font=nomosFont(27,600);
 ctx.fillText(title,64,38,316);
 ctx.fillStyle='#765934';ctx.font=nomosFont(21);ctx.textAlign='right';
 ctx.fillText(source,654,38,263);
 ctx.font=nomosFont(25);
 const start=114+Math.min(238,Math.max(...top.map(d=>ctx.measureText(d.name).width)));
 const span=539-start;
 top.forEach(({name,value,label},i)=>{
  const y=77+i*34;
  ctx.fillStyle='#765934';ctx.font=nomosFont(23);ctx.fillText(String(i+1),81,y);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(25);ctx.fillText(name,start-16,y,start-114);
  ctx.fillStyle='#e4dfce';ctx.fillRect(start,y-10,span,20);
  ctx.fillStyle=i?'#36756b':'#ab542c';
  ctx.fillRect(start,y-10,span*value/top[0].value,20);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(26,600);ctx.fillText(label,654,y,105);
 });
 ctx.textAlign='left';
}
function drawPopulationChart(ctx:CanvasRenderingContext2D,title:string,{year,top}:{year:number;top:{name:string;population:number}[]}){
 const unit=top[0].population>=100000?10000:1;
 drawRankBars(ctx,title+'（'+(unit===1?'人':'万人')+'）','GHS-POP · '+year+' 年估算',top.map(({name,population})=>{
  const value=population/unit;
  const label=unit===1?String(Math.max(1,Math.round(value))):value<.1?'<0.1':String(Number(value.toFixed(1)));
  return {name,value,label};
 }));
}
function drawRiverChart(ctx:CanvasRenderingContext2D,rivers:CountryProfile['rivers'],chart:Extract<Chart,{rivers?:unknown}>){
 const international='#326e9a',domestic='#ad572d';
 ctx.fillStyle='#302d23';ctx.font=nomosFont(25,600);
 ctx.fillText(chart.estimated?'境内河长估算（公里）':'境内河长（公里）',64,38,278);
 if(chart.maxFlow){
  ctx.font=nomosFont(19);ctx.fillStyle='#765934';
  const flow=Number(chart.maxFlow.flowCms.toPrecision(3));
  ctx.fillText(`已匹配河段中年均流量最高 · ${chart.maxFlow.name} ${flow} m³/s（模型估算）`,64,66,590);
 }
 ctx.font=nomosFont(25);
 for(const [i,label] of ['国际河流','国内河流'].entries()){
  const x=370+i*135;
  ctx.fillStyle=i?domestic:international;ctx.fillRect(x,29,17,17);
  ctx.fillStyle='#272e29';ctx.fillText(label,x+23,38);
 }
 ctx.font=nomosFont(27);
 const start=114+Math.min(226,Math.max(...rivers.map(r=>ctx.measureText(r.name).width)));
 const span=548-start;
 ctx.textAlign='right';
 rivers.forEach(({name,km,international:crosses},i)=>{
  const y=(chart.maxFlow?95:70)+i*32;
  ctx.fillStyle='#765934';ctx.font=nomosFont(23);ctx.fillText(String(i+1),81,y);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(27);ctx.fillText(name,start-16,y,start-114);
  ctx.fillStyle='#e4dfce';ctx.fillRect(start,y-9,span,18);
  ctx.fillStyle=crosses?international:domestic;
  ctx.fillRect(start,y-9,span*km/rivers[0].km,18);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(27,600);
  ctx.fillText(km<.1?'<0.1':String(Math.round(km*10)/10),654,y,96);
 });
 ctx.textAlign='left';
}
function drawAreaChart(ctx:CanvasRenderingContext2D,chart:Extract<Chart,{shares:unknown}>){
 const {shares,height,title,source,credits}=chart;
 const cx=180,cy=151,r=109;
 let angle=-Math.PI/2;
 const color=(name:string,i:number)=>'ethnic' in chart?('color' in shares[i]&&shares[i].color)||ethnicPalette[i]:shareColors[name as keyof typeof shareColors];
 for(const [i,{name,percent}] of shares.entries()){
  if(!percent)continue;
  const end=angle+percent*Math.PI/50;
  ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,angle,end);ctx.closePath();
  ctx.fillStyle=color(name,i);ctx.fill();
  angle=end;
 }
 ctx.font=nomosFont(33,600);ctx.fillStyle='#302d23';ctx.fillText(title,338,60);
 ctx.font=nomosFont(25);ctx.fillStyle='#765934';ctx.textAlign='right';ctx.fillText(source,650,60,165);
 if(credits){
  ctx.font=nomosFont(19);ctx.textAlign='center';
  credits.forEach((s,i)=>ctx.fillText(s,cx,287+i*25,238));
 }
 const gap=Math.min(45,(height-95)/Math.max(1,shares.length-1));
 const middle=(height+109)/2;
 shares.forEach(({name,percent},i)=>{
  const y=middle+(i-(shares.length-1)/2)*gap;
  ctx.fillStyle=color(name,i);ctx.fillRect(340,y-11,22,22);
  ctx.fillStyle='#272e29';ctx.font=nomosFont(gap<40?29:32,percent===shares[0].percent?600:400);
  ctx.textAlign='left';ctx.fillText(name,378,y,153);
  ctx.textAlign='right';ctx.fillText(percent>0&&percent<.1?'<0.1%':percent.toFixed(1)+'%',650,y,115);
 });
 ctx.textAlign='left';
}

// Fade each panel as a single image, keeping the flag, paper and text together.
function noteRenderer(p:CountryProfile,flag?:HTMLImageElement){
 const {width}=photoHudPanel,pad=44,lineHeight=55;
 const introSpacing=46;
 const introHeight=189+(p.introduction.length-1)*introSpacing+43;
 const chapterHeight=(stage:Stage,lines:string[])=>lines.length*lineHeight+68+(chapterChart(p,stage)?.height??0);
 const paper=document.createElement('canvas');
 paper.width=width+2*pad;
 paper.height=Math.max(introHeight,...chapters.map(stage=>chapterHeight(stage,p.chapters[stage])))+2*pad;
 const ctx=paper.getContext('2d')!;
 function begin(){
  ctx.clearRect(0,0,paper.width,paper.height);
  ctx.save();ctx.translate(pad,pad);
 }
 function place(out:CanvasRenderingContext2D,y:number,alpha:number){
  ctx.restore();
  out.save();out.globalAlpha=alpha;
  out.drawImage(paper,margin-pad,y-pad);
  out.restore();
 }
 function country(){
  panel(ctx,width,introHeight);
  if(flag)ctx.drawImage(flag,56,32,128,96);
  else{
   const stripe=(p.vertical?160:96)/p.stripes.length;
   p.stripes.forEach((ink,i)=>{
    ctx.fillStyle=ink;
    if(p.vertical)ctx.fillRect(40+i*stripe,32,stripe,96);
    else ctx.fillRect(40,32+i*stripe,160,stripe);
   });
  }
  ctx.strokeStyle='#48372655';ctx.strokeRect(flag?56:40,32,flag?128:160,96);
  ctx.fillStyle='#222a25';ctx.font=nomosFont(50,600);ctx.fillText(p.name,232,57,436);
  ctx.fillStyle='#765934';ctx.font=nomosFont(31);ctx.fillText(p.nativeName,234,111,436);
  ctx.fillStyle='#b49762';ctx.fillRect(40,151,width-80,1);
  ctx.fillStyle='#32372e';ctx.font=nomosFont(34);
  p.introduction.forEach((line,i)=>ctx.fillText(line,40,189+i*introSpacing,width-80));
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
   if('population' in chart)drawPopulationChart(ctx,chart.title,chart.population);
   else if('economic' in chart)drawRankBars(ctx,'一级行政区经济占比','经济场积分 · 全国占比',
    chart.economic.map(({name,percent})=>({name,value:percent,label:percent>0&&percent<.1?'<0.1%':percent.toFixed(1)+'%'})));
   else if('rivers' in chart)drawRiverChart(ctx,chart.rivers,chart);
   else drawAreaChart(ctx,chart);
   ctx.fillStyle='#b49762';ctx.fillRect(64,chart.height+25,592,1);
   ctx.translate(0,chart.height);
  }
  lines.forEach((line,i)=>{
   ctx.font=nomosFont(35,i===0?600:400);
   ctx.fillStyle=i===0?'#60441e':'#272e29';
   ctx.fillText(line,64,64+i*lineHeight,width-98);
  });
  ctx.restore();
 }
 return (out:CanvasRenderingContext2D,f:ReturnType<typeof filmFrame>)=>{
  if(f.card){
   begin();country();
   place(out,145-20*(1-f.card),f.card);
  }
  if(!f.noteOpacity)return;
  begin();
  let height=110;
  if(f.mode==='peel'&&f.stage!=='complete'){
   panel(ctx,width,height);
   ctx.beginPath();ctx.rect(12,10,width-24,height-20);ctx.clip();
   if(f.previous!=='complete')title(f.previous,57-64*f.textOpacity,f.previousOpacity);
   title(f.stage,57+64*(1-f.textOpacity),f.textOpacity);
  }else{
   const before=f.previous==='blank'||f.previous==='complete'?null:p.chapters[f.previous];
   const after=f.stage==='complete'||f.stage==='blank'?null:p.chapters[f.stage];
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
  place(out,h-margin-height+16*(1-f.noteOpacity),f.noteOpacity);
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

const markerHeight=164,markerGap=48;
const markerNameFont=nomosFont(37,600),markerDetailFont=nomosFont(29);
function markerLayout(ctx:CanvasRenderingContext2D,f:ReturnType<typeof filmFrame>,globe:GlobeCamera,pose:GlobeFrame){
 const focus=f.focus;
 if(!focus?.point||!focus.opacity||f.stage==='complete')return;
 const target=globe.projectLonLat(focus.point.lon*DEG,focus.point.lat*DEG,pose);
 if(!target.visible)return;
 // A distant next stop can be outside the current zoom or under the caption cards.
 // Point towards it from the edge until the actual site comes into view.
 const top=-markerHeight-markerGap;
 const p={x:Math.max(800,Math.min(w-40,target.x)),y:Math.max(36-top,Math.min(h-40,target.y))};
 const dx=target.x-p.x,dy=target.y-p.y;
 const angle=dx||dy?Math.atan2(dy,dx):undefined;
 const title=layerNames[focus.layer]+'  '+(focus.index+1)+' / '+focus.count;
 const {name,detail}=focus.point;
 ctx.save();
 ctx.font=markerNameFont;
 const nameWidth=ctx.measureText(name).width;
 ctx.font=markerDetailFont;
 const width=Math.min(720,Math.max(230,Math.ceil(Math.max(nameWidth,ctx.measureText(detail).width))+58));
 ctx.restore();
 const left=Math.min(62,w-40-width-p.x);
 return {p,title,width,name,detail,opacity:focus.opacity,left,top,angle};
}
function drawMarker(ctx:CanvasRenderingContext2D,marker:NonNullable<ReturnType<typeof markerLayout>>){
 const {p,title,width,name,detail,opacity,left,top,angle}=marker;
 ctx.save();
 ctx.globalAlpha=opacity;
 ctx.translate(p.x,p.y);
 ctx.font=markerNameFont;
 ctx.shadowColor='rgba(10,18,14,.58)';ctx.shadowBlur=14;
 ctx.strokeStyle='#fff2c8';ctx.lineWidth=4;
 ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(Math.max(left+18,Math.min(left+width-18,0)),top+markerHeight);ctx.stroke();
 ctx.fillStyle='#253b34';
 ctx.fillRect(left,top,width,markerHeight);
 ctx.shadowBlur=0;
 ctx.strokeStyle='#e5c481';ctx.lineWidth=2;ctx.strokeRect(left+1,top+1,width-2,markerHeight-2);
 ctx.textAlign='left';ctx.textBaseline='middle';
 ctx.fillStyle='#fff9e8';ctx.fillText(name,left+27,top+77,width-54);
 ctx.font=markerDetailFont;ctx.fillStyle='#e2ece2';ctx.fillText(detail,left+27,top+126,width-54);
 ctx.font=nomosFont(24);ctx.fillStyle='#efd398';ctx.fillText(title,left+27,top+30);
 ctx.beginPath();ctx.arc(0,0,19,0,Math.PI*2);
 ctx.fillStyle='#9b3925';ctx.fill();ctx.strokeStyle='#fff4d0';ctx.lineWidth=5;ctx.stroke();
 ctx.beginPath();
 if(angle===undefined)ctx.arc(0,0,7,0,Math.PI*2);
 else{
  ctx.rotate(angle);ctx.moveTo(14,0);ctx.lineTo(-8,10);ctx.lineTo(-8,-10);ctx.closePath();
 }
 ctx.fillStyle='#fff4d0';ctx.fill();
 ctx.restore();
}

async function prepare(map:NomosMap,scene:PhotoFilmScene,signal:AbortSignal){
 const {rings,displayQuality,profile}=scene;
 const {gpu,cities,state,globe}=map.renderer;
 state.countryPaintMap=photoMap(scene.photoEdits);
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
 const editMask=regions.length?surface():undefined;
 const editedBorder:PhotoFilmScene['rings'][number]=[];
 let from=Infinity,to=-Infinity;
 function countryOutline(frame:GlobeFrame){
  const overview=frame===layout;
  let outline=new Path2D();
  function project(ring:PhotoFilmScene['rings'][number],path:Path2D,required:boolean){
   ring.forEach(([x,y],i)=>{
    const p=projection.projectMercator(x,y,frame);
    if(!p.visible&&required&&overview)throw Error('国土超出球面镜头');
    const offset=p.x+p.y*sweepSlope;
    if(required&&overview){from=Math.min(from,offset);to=Math.max(to,offset);}
    if(i)path.lineTo(p.x,p.y);else path.moveTo(p.x,p.y);
   });
   path.closePath();
  }
  for(const ring of rings.slice(0,scene.baseRings??rings.length))project(ring,outline,true);
  // Resolve overlapping edits in order, including regions given away by the subject.
  if(editMask){
   const mask=editMask;
   mask.globalCompositeOperation='source-over';mask.clearRect(0,0,w,h);mask.fill(outline,'evenodd');
   for(const edit of regions){
    const include=edit.destination===scene.subjectId;
    mask.globalCompositeOperation=include?'source-over':'destination-out';
    for(const polygon of edit.geometry){
     const path=new Path2D();
     for(const ring of polygon)project(ring,path,include);
     mask.fill(path,'evenodd');
    }
   }
   const pixels=mask.getImageData(0,0,w,h).data;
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
 async function render(layers:ReturnType<typeof filmLayers>,shot=settled,stage?:Stage){
  const usDistribution=!!scene.usCensus&&stage==='ethnicity';
  signal.throwIfAborted();
  const removeMeter=map.prepareFrame(({globeFrame})=>{if(globeFrame)meterShot(globeFrame);});
  // Bearing lives on the globe itself, outside renderFrame's view settings.
  const previousBearing=globe.bearing;
  try{
   globe.bearing=shot.bearing*DEG;
   const frame=await map.renderFrame({...view,camera:shot.camera,globePitch:shot.pitch,
    layers:{...layers,population:false,ethnicity:usDistribution}});
   if(usDistribution&&!gpu.demographics.usCensus)throw Error('未载入美国普查小区地图');
   if(!gpu.globalReady||gpu.error||gpu.paletteError||gpu.gl.isContextLost())throw Error(gpu.error||gpu.paletteError||'地图渲染未就绪');
   return frame;
  }finally{globe.bearing=previousBearing;removeMeter();}
 }

 // Capture the standard political map, without a country highlight or custom ink.
 const standard=filmLayers('complete');
 const output=await render(standard);
 const complete=surface();complete.drawImage(output,0,0);
 const pose=projection.frame(w,h,view.globeLighting,view.sunLon);
 meterShot(pose);
 // Draw labels last so text crossing the mask edge stays intact. Both sets share one globe pose.
 const allLabels=surface(),foreignLabels=surface();
 const cityState={...state,cities:true,globeFrame:pose};
 cities.draw(allLabels,camera,cityState);
 const inside=(city:{x:number;y:number})=>{
  const p=globe.projectMercator(city.x,city.y,pose);
  return p.visible&&foreignLabels.isPointInPath(outline,p.x,p.y,'evenodd');
 };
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
 base.drawImage(await render({...standard,cities:false}),0,0);
 function snapshot(source:CanvasImageSource,showCities:boolean){
  const ctx=surface();
  ctx.drawImage(base.canvas,0,0);
  ctx.save();ctx.clip(outline,'evenodd');ctx.drawImage(source,0,0);ctx.restore();
  ctx.drawImage(showCities?allLabels.canvas:foreignLabels.canvas,0,0);
  return ctx.canvas;
 }

 const layers={} as Record<Stage,HTMLCanvasElement>;
 layers.complete=complete.canvas;
 for(const stage of stages){
  if(stage==='complete'||stage==='cities')continue;
  const flags=filmLayers(stage);
  const source=await render({...flags,cities:false},settled,stage);
  layers[stage]=snapshot(source,flags.cities);
  if(stage==='ethnicity')drawEthnicity(layers[stage].getContext('2d')!,scene,projection,pose,outline);
  if(stage==='economy')layers.cities=snapshot(source,true);
 }
 const plain=snapshot(await render({...standard,regionFill:false,cities:false}),true);
 const ctx=output.getContext('2d')!;
 const drawNotes=profile?noteRenderer(profile,flag):undefined;
 const timeline=profile?filmTimeline(profile.markers):undefined;
 const shotAt=timeline?filmTrack(camera,timeline):undefined;
 const backdrop=surface();
 async function renderFocus(frame:ReturnType<typeof filmFrame>,shot:typeof settled){
  projection.syncFromMercator(shot.camera);
  const local=projection.frame(w,h,view.globeLighting,view.sunLon);
  meterShot(local);
  const boundary=countryOutline(local);
  const marker=markerLayout(ctx,frame,projection,local);
  const flags=filmLayers(frame.stage);
  backdrop.clearRect(0,0,w,h);
  backdrop.drawImage(await render({...standard,cities:false},shot),0,0);
  const source=await render({...flags,cities:false},shot,frame.stage);
  backdrop.save();backdrop.clip(boundary,'evenodd');backdrop.drawImage(source,0,0);backdrop.restore();
  ctx.drawImage(backdrop.canvas,0,0);
  cities.draw(ctx,shot.camera,{...state,cities:true,globeFrame:local},flags.cities&&!marker?undefined:{
   domain:boundary,opacity:[flags.cities&&marker?1-marker.opacity:0,1],group:city=>{
    const p=projection.projectMercator(city.x,city.y,local);
    if(!flags.cities)return p.visible&&ctx.isPointInPath(boundary,p.x,p.y,'evenodd')?0:1;
    if(!marker||!p.visible)return 1;
    // Leave room for the city's text on either side of its map anchor.
    const dx=p.x-marker.p.x,dy=p.y-marker.p.y;
    const nearPin=dy>=-94&&dy<52&&Math.abs(dx)<190;
    const nearTitle=dy>=marker.top-32&&dy<marker.top+markerHeight+32&&dx>marker.left-165&&dx<marker.left+marker.width+165;
    return nearPin||nearTitle?0:1;
   },
  });
  if(frame.stage==='ethnicity')drawEthnicity(ctx,scene,projection,local,boundary,marker);
  if(marker)drawMarker(ctx,marker);
 }
 async function renderAt(time:number){
  if(!drawNotes||!profile||!timeline||!shotAt)throw Error('缺少视频介绍');
  const frame=filmFrame(time,timeline);
  const shot=shotAt(time);
  // Keep the thematic layer visible on the return after the last label fades.
  if(frame.mode==='explain'&&(shot.camera!==camera||frame.focus?.opacity)){
   await renderFocus(frame,shot);
  }else if(shot.camera!==camera){
   await render(standard,shot);
  }else if(frame.blend===1){
   ctx.drawImage(layers[frame.stage],0,0);
  }else{
   ctx.drawImage(layers[frame.previous],0,0);
   const reverse=frame.mode!=='peel';
   const swapping=frame.previous==='complete'||frame.stage==='complete';
   const lead=swapping ? .12 : 0;
   const progress=frame.blend*(1+lead);
   if(swapping)sweep(ctx,outline,from,to,plain,progress,reverse);
   sweep(ctx,outline,from,to,layers[frame.stage],progress-lead,reverse);
  }
  drawNotes(ctx,frame);
  const {x,y,scale}=shot.camera;
  const ground=hudGroundScale(scale,mercatorToLonLat(x,y).lat);
  drawMapHud(ctx,shot.camera,w,frame.hudTime,0,ground,profile.name,logo,photoHudPanel);
 }
 return {renderAt,cityLabels,reference(stage:Stage){
  if(!stages.includes(stage)||stage==='blank')throw Error('无效的参考图层');
  return layers[stage].toDataURL('image/jpeg',.95).split(',')[1];
 }};
}

export function photoFilmRenderer(map:NomosMap,signal:AbortSignal){
 let draw:Awaited<ReturnType<typeof prepare>>|undefined;
 return {
  async load(scene:PhotoFilmScene){draw=await prepare(map,scene,signal);return draw.cityLabels;},
  renderAt(time:number){
   if(!draw)throw Error('请先加载国家视频');
   return draw.renderAt(time);
  },
  reference(stage:Stage){
   if(!draw)throw Error('请先加载国家地图');
   return draw.reference(stage);
  },
 };
}
