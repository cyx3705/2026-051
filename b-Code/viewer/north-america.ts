import {isWestward,secessions} from '../contracts/westward.js';
import {calendarDayMs,type HistoricalEvent,type HistoricalTimeline,type LandView} from '../contracts/project.js';
import {drawBorders,type BorderInk} from './northern-borders.js';
import type {MapState} from '../src/engine-types.js';
import {createChangeOverlay,createDepartureEffect,type ChangeData} from './history-changes.js';
import type {MapLayerDrawContext} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import type {JourneyFrame,HistoryFootprint} from '../contracts/journey.js';
import type {MapFieldStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
export type ControlLegend=MapFieldStyle['legend'];
import {project,type Geometry,type Pose} from './land-geometry.js';
type Entry={date:string;kind:string;until?:string;sources:string[];nation?:string;variant?:string;differentSchedule?:boolean;ioa?:string;note?:string;proposal?:string};
export type Feature={ink?:BorderInk;id:string;name:string;zh:string;source:string;evidence?:string;kind:string;geometry:Geometry;events?:Entry[];start?:string;until?:string};
type Atlas={version:number;features:Feature[];crosswalk:string};
export type LandChange=Entry&{feature:Feature};
type RenderContext=CanvasRenderingContext2D;
const kinds:Record<string,string>={
 cession:'土地割让',reserve:'保留地记录',unratified:'未获批准',record:'原表条目',treaty:'条约区',
 aggregate:'汇总区',dispute:'争议范围',boundary:'历史界线',homeland:'传统地域',agreement:'协议待批',statute:'法令调整',opening:'开放公告',taking:'强制取得',ratification:'国会批准',
 treaty_site:'条约地点',treaty_extent:'条约关联范围',
};
export const actionName=(kind:string)=>kinds[kind]??kind;
export function landChanges(features:Feature[]):LandChange[]{
 return features.flatMap(feature=>(feature.events??[{
  date:feature.start!,until:feature.until,kind:feature.kind,sources:[feature.source],
 }]).map(event=>({...event,feature}))).sort((a,b)=>a.date.localeCompare(b.date)||a.feature.id.localeCompare(b.feature.id,'en',{numeric:true}));
}
export function matchesView(event:LandChange,mode:LandView){
 if(mode==='off')return false;
 if(mode==='cessions')return event.kind==='cession'||event.kind==='taking'||event.kind==='ratification';
 if(mode==='homelands')return event.kind==='homeland';
 if(mode==='frontiers')return event.kind==='dispute'||event.kind==='boundary';
 if(mode==='treaties')return event.kind==='treaty'||event.kind==='treaty_site'||event.kind==='aggregate';
 return !event.feature.ink?.endsWith('Offer')&&event.kind!=='homeland'&&event.kind!=='aggregate';
}

export function visibleChanges(rows:LandChange[],date:string,mode:LandView){
 const latest=new Map<Feature,LandChange>();
 const recent=new Date(Date.parse(date)-365*calendarDayMs).toISOString().slice(0,10);
 for(const event of rows){
  if(event.date>date)break;
  if(!matchesView(event,mode)||event.until&&date>=event.until)continue;
  // A schedule mention need not transfer land. Neither a proposal nor an
  // unclassified entry should paint over an earlier confirmed transaction.
  if((event.kind==='record'||event.kind==='unratified')&&event.date!==date)continue;
  latest.set(event.feature,event);
 }
 return [...latest.values()].sort((a,b)=>Number(a.date>=recent)-Number(b.date>=recent));
}

const threeBlues=(mode?:LandView)=>mode==='changes'||mode==='cessions';
export function createLandLayer(atlas:Atlas,parcels:HistoricalEvent[]=[],changes?:ChangeData,style?:MapFieldStyle){
 if(atlas.version!==4||!atlas.features?.length)throw Error('北美土地专题版本不匹配');
 const rows=landChanges(atlas.features);
 const borders=atlas.features.filter(f=>f.ink);
 const flash=changes&&createChangeOverlay(changes);
 const captions=new Map(parcels.map(e=>[e.id,e]));
 const dated=rows.filter(r=>matchesView(r,'changes')).map(r=>{
  const date=parcelEvent(r,captions)?.date;
  return date&&date!==r.date?{...r,date}:r;
 }).sort((a,b)=>a.date.localeCompare(b.date));
 const cessions=dated.filter(r=>matchesView(r,'cessions'));
 const transfers=cessions.filter(r=>r.kind!=='ratification');
 function through(rows:LandChange[],date:string){
  let lo=0,hi=rows.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1;
   if(rows[mid].date<=date)lo=mid+1;else hi=mid;
  }
  return lo;
 }
 const paths=new Map<Feature,ReturnType<typeof project>>();
 let poseKey='',last='',display:LandChange[]=[];
 function draw(ctx:RenderContext,pose:Pose,width:number,height:number,date:string,mode:LandView,selection?:LandChange,caption=false,cue?:JourneyFrame){
  const tiered=threeBlues(mode);
  const northern=borders.length>0&&mode==='frontiers';
  if(mode==='off'||tiered&&!selection&&!caption&&!northern)return;
  const {globeFrame:f,camera}=pose;
  const key=[width,height,camera.x,camera.y,camera.scale,f?.lon,f?.lat,f?.pitch,f?.bearing,f?.distance].join('/');
  if(key!==poseKey){paths.clear();poseKey=key;}
  if(!tiered&&last!==mode+date){display=visibleChanges(rows,date,mode);last=mode+date;}
  const chosen=selection&&selection.date<=date&&matchesView(selection,mode)&&(!selection.until||date<selection.until)?selection:undefined;
  const geometry=(feature:Feature)=>{
   let item=paths.get(feature);
   if(!item){item=project(feature.geometry,pose,width,height);paths.set(feature,item);}
   return item;
  };
  if(northern)drawBorders(ctx,borders,pose,width,height,date,mode,geometry,chosen?.feature,cue);
  if(tiered&&!selection&&!caption)return;
  const labels:{x:number;y:number;text:string;size:number}[]=[];
  const now=Date.parse(date);
  let recent:LandChange|undefined;
  let sameDay=0;
  const rank=(e:LandChange)=>e.kind==='cession'||e.kind==='taking'?3:e.kind==='reserve'||e.kind==='treaty'?2:1;
  ctx.save();
  ctx.lineJoin='round';ctx.lineCap='round';
  // Playback uses the GPU field only. For the export legend visit at most
  // the past year's events, without projecting them or scanning the atlas.
  let records=display;
  if(tiered){
   const entries=mode==='cessions'?cessions:dated;
   records=caption?entries.slice(through(entries,new Date(now-365*calendarDayMs).toISOString().slice(0,10)),through(entries,date))
    .filter(r=>(!r.until||date<r.until)&&(!(r.kind==='record'||r.kind==='unratified')||r.date===date)):[];
  }
  for(const row of chosen?[...records.filter(e=>e.feature!==chosen.feature),chosen]:records){
   const {feature,kind}=row;
   if(feature.ink)continue;
   const homeland=kind==='homeland',frontier=kind==='dispute'||kind==='boundary';
   const point=feature.geometry.type==='Point';
   const active=row===chosen||(!chosen&&!homeland&&!frontier&&now-Date.parse(row.date)<365*calendarDayMs);
   if(active){
    if(!recent||recent.date<row.date){recent=row;sameDay=1;}
    else if(recent.date===row.date){sameDay++;if(rank(row)>rank(recent))recent=row;}
   }
   // In the main atlas only an explicitly inspected record gets a locator.
   if(tiered&&row!==chosen)continue;
   const {path,anchor,span,fill}=geometry(feature);
   if(!style)continue;
   const color=style.land(kind,feature.id);
   const muted=kind==='record'||kind==='unratified'||kind==='aggregate';
   ctx.setLineDash(frontier||muted?[4,3]:[]);
   if(fill&&!tiered&&(!muted||row===chosen)){
    ctx.fillStyle=active?style.activeFill:color;
    ctx.globalAlpha=point? .88:active? .73:homeland? .32:frontier? .20:kind==='cession'? .02:.11;
    ctx.fill(path,'evenodd');
   }
   ctx.strokeStyle=tiered?style.selection:active?style.activeStroke:color;
   ctx.globalAlpha=active? .99:frontier? .92:.75;
   ctx.lineWidth=row===chosen?3:active?2:frontier?1.5:homeland? .9:.65;
   ctx.stroke(path);
   if(row===chosen&&anchor&&span<24){
    ctx.setLineDash([]);ctx.beginPath();ctx.arc(anchor[0],anchor[1],14,0,2*Math.PI);
    ctx.strokeStyle=style.pin;ctx.lineWidth=2;ctx.stroke();
   }
   if(anchor&&(homeland||frontier||row===chosen||kind==='treaty_extent'||span>150&&kind==='treaty')){
    const [x,cy]=anchor,y=row===chosen&&span<24?cy-24:cy,text=feature.zh.split(/[（(·／〔]/)[0].replace(/^原图名：/,'').trim();
    if(text&&text.length<32&&(!text.startsWith('原图未具名')||row===chosen))labels.push({x,y,text,size:row===chosen?Infinity:span});
   }
  }
  const labelSize=Math.min(25,Math.max(13,Math.round(width/126)));
  ctx.setLineDash([]);ctx.globalAlpha=1;ctx.font='500 '+labelSize+'px "Microsoft YaHei", sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  const occupied:number[][]=[];
  for(const {x,y,text,size} of labels.sort((a,b)=>b.size-a.size)){
   const w=ctx.measureText(text).width/2+3;
   if(w*1.35>size||x-w<0||x+w>width||y<12||y>height-12||occupied.some(([l,r,v])=>x+w>l&&x-w<r&&Math.abs(y-v)<labelSize+4))continue;
   occupied.push([x-w,x+w,y]);ctx.lineWidth=3;ctx.strokeStyle='#fff7dcdb';ctx.strokeText(text,x,y);
   ctx.fillStyle='#252319';ctx.fillText(text,x,y);
  }
  if(caption&&width>=700){
   const heading=mode==='cessions'?'美国土地变迁 · 累计 '+through(transfers,date)+' 条地块记录':
    mode==='homelands'?'原住民传统地域 · 历史参考':mode==='frontiers'?'争议范围与历史边界':
    mode==='treaties'?'加拿大历史条约区':'美国西进 · 领土变迁';
   const label=recent&&parcelEvent(recent,captions)?.title;
   const detail=recent?[recent.date,sameDay>1?'同日共 '+sameDay+' 条':'',label??(actionName(recent.kind)+'  '+recent.feature.zh)].filter(Boolean).join('  '):
    mode==='homelands'?'Driver 等（1953） · Perreault 数字化（2025）':'';
   const font=Math.max(13,Math.round(width/108)),margin=Math.round(width*.025);
   ctx.font=font+'px "Microsoft YaHei", sans-serif';ctx.textAlign='right';
   const max=width*.305;
   let line=detail;
   while(line&&ctx.measureText(line).width>max-font*2)line=line.slice(0,-1);
   if(line!==detail)line+='…';
   const w=Math.max(ctx.measureText(heading).width,ctx.measureText(line).width,tiered?font*19:0)+font*1.5;
   const h=font*((line?3.6:2.1)+(tiered?1.65:0));
   ctx.fillStyle='#f5ecd7ee';ctx.fillRect(width-margin-w,height-margin-h,w,h);
   ctx.fillStyle='#302a1e';ctx.fillText(heading,width-margin-font*.75,height-margin-h+font);
   if(line)ctx.fillText(line,width-margin-font*.75,height-margin-h+font*2.55);
   if(tiered){
    ctx.textAlign='left';
    const left=width-margin-w+font*.75;
    style?.legend.forEach(([color,title],i)=>{
     const x=left+i*(w-font*1.5)/3,y=height-margin-font*1.12;
     ctx.fillStyle=color;ctx.fillRect(x,y-font*.43,font*1.18,font*.86);
     ctx.fillStyle='#302a1e';ctx.fillText(title,x+font*1.5,y);
    });
   }
  }
  ctx.restore();
 }
 return {rows,draw,flash,departure:changes&&createDepartureEffect(changes),captions,crosswalk:atlas.crosswalk};
}

async function asset(name:string,signal:AbortSignal){
 const response=await fetch(new URL('./'+name+'.json',import.meta.url),{signal});
 if(!response.ok)throw Error('缺少历史地图数据 '+name);
 return response.json();
}
export async function loadHistoryFootprints(signal:AbortSignal,optional=false):Promise<Record<string,HistoryFootprint[]>>{
 const response=await fetch(new URL('./history-footprints.json',import.meta.url),{signal});
 if(optional&&response.status===404)return {};
 if(!response.ok)throw Error('缺少历史地图数据 history-footprints');
 return response.json();
}
export function westwardChanges(periods:ChangeData['periods'],states:ChangeData['states']):ChangeData{
 return {periods,states,departureDays:new Set(Object.keys(secessions))};
}
export async function loadLandLayer(signal:AbortSignal,style:MapFieldStyle,footprints=loadHistoryFootprints(signal)){
 const [atlas,parcels,areas,states]=await Promise.all([asset('north-america-history',signal),
  asset('westward-parcels',signal),footprints,asset('history-state-changes',signal)]);
 return createLandLayer(atlas,parcels.events,westwardChanges(areas.USA,states),style);
}


const explanation:Record<LandView,string>={
 changes:'北部争议地按美国正式主张纳入政权场，浅蓝为宣称领土。州界在宣称区截断，交接后按州籍着色。切换到争议边界可查双方主张线与驻地。',
 cessions:'查阅记录可定位单个地块。已入联州内的地块在割让后直接转深蓝。州界与交接日期均按历史资料估计。',
 homelands:'Driver 等 1953 年图集的跨时期民族语言区。此层不随年份变动，不能据此判断某年实际控制范围。原始许可标注有分歧，商用前请核实。',
 treaties:'紫色为加拿大历史条约区。分批加入与合并范围详见各条记录，边界为历史概略。',
 frontiers:'浅蓝为美国宣称。美蓝英红，长虚线为主张，短点线为未采纳方案，深绿为定界，紫色为临时界。实心点为驻守，空心点为商站或聚落。线位概绘。',
 off:'',
};

export function parcelEvent(row:LandChange,events:ReadonlyMap<string,HistoricalEvent>){
 if(row.feature.kind!=='us'||(row.kind!=='cession'&&row.kind!=='taking'))return;
 return events.get('westward-land-'+row.feature.id.toLowerCase());
}

export function mountLandInspector(panel:HTMLElement,signal:AbortSignal,style:MapFieldStyle,redraw:()=>void,seek:(date:string)=>void){

 const eventFor=(row:LandChange)=>layer&&parcelEvent(row,layer.captions);
 const select=panel.querySelector<HTMLSelectElement>('[data-na-view]')!;
 const key=panel.querySelector<HTMLElement>('[data-na-key]')!;
 const blueKey=panel.querySelector<HTMLElement>('[data-na-blues]')!;
 const blueLabel=panel.querySelector<HTMLElement>('[data-na-label]')!;
 blueKey.replaceChildren();
 for(const [color,title] of style.legend){
  const slot=document.createElement('span'),chip=document.createElement('i');
  chip.style.background=color;slot.append(chip,title);blueKey.append(slot);
 }
 const inspect=panel.querySelector<HTMLDetailsElement>('[data-na-inspect]')!;
 const find=panel.querySelector<HTMLInputElement>('[data-na-find]')!;
 const list=panel.querySelector<HTMLSelectElement>('[data-na-row]')!;
 const description=panel.querySelector<HTMLElement>('[data-na-description]')!;
 const links=panel.querySelector<HTMLElement>('[data-na-sources]')!;
 const prev=panel.querySelector<HTMLButtonElement>('[data-na-prev]')!;
 const next=panel.querySelector<HTMLButtonElement>('[data-na-next]')!;
 const show=panel.querySelector<HTMLButtonElement>('[data-na-show]')!;
 let layer:Awaited<ReturnType<typeof loadLandLayer>>|undefined;
 let task:Promise<void>|undefined;
 let project:HistoricalTimeline|undefined;
 let selected:LandChange|undefined;
 let items:LandChange[]=[];
 const mode=()=>project?.landView??'off';
 const title=(row:LandChange)=>{
  const event=eventFor(row);
  if(event)return event.date+' · '+event.title;
  return row.kind==='homeland'?row.feature.zh:
   [row.date,actionName(row.kind),row.feature.kind==='us'?row.feature.id:'',row.feature.zh].filter(Boolean).join(' · ');
 };
 function choose(jump:boolean){
  const index=list.selectedIndex;
  const row=items[index];
  prev.disabled=index<=0;next.disabled=index<0||index>=items.length-1;
  show.textContent=mode()==='homelands'?'高亮地域':'定位日期';
  show.disabled=!row;links.replaceChildren();
  if(!row){description.textContent='没有匹配的记录';selected=undefined;redraw();return;}
  const {feature}=row;
  const parts=[title(row),feature.name];
  if(row.note)parts.push(row.note);
  if(row.nation&&row.nation!==feature.name)parts.push('研究标名 '+row.nation);
  if(row.variant)parts.push('Saunt 另记 '+row.variant+'，此处采用林务局日期');
  if(row.differentSchedule)parts.push('研究日期与林务局条目不同，分开呈现');
  if(feature.name.startsWith('Morris '))parts.push('底图原注与省档案有差异时采用省档案日期');
  if(row.kind==='cession')parts.push('按史料所列日期显示，签订、批准和实际交接时间可能不同');
  if(row.kind==='treaty_extent')parts.push('按关联地块或条约地理描述复原，范围有缺漏');
  if(row.kind==='record'&&!row.note)parts.push('该次记录性质待核，不计为割让');
  if(row.kind==='reserve')parts.push('仅标出历史设立或调整记录，不代表持续至今');
  if(row.kind==='treaty_site')parts.push('仅在签署当日标出约略位置');
  if(row.kind==='unratified')parts.push((row.proposal==='cession'?'拟议割让':'拟定保留地')+'所在的加州条约未获批准');
  if(feature.ink)parts.push('显示至 '+row.until+' 之前，日期按所据文件或地图分期');
  if(!feature.ink&&feature.geometry.type==='Point')parts.push('点位仅用于定位，边界待考');
  const event=eventFor(row);
  description.textContent=event?.description?event.date+'　'+event.description:parts.join('。');
  const sources=new Set<string>();
  function add(url:string,text:string){
   if(!/^https?:\/\//.test(url)||sources.has(url))return;
   const link=document.createElement('a');link.textContent=text;link.href=url;link.target='_blank';link.rel='noopener noreferrer';
   links.append(link);sources.add(url);
  }
  if(event)add(event.source,'地块依据');
  for(const url of row.sources)add(url,feature.kind==='us'&&url.includes('archive.org/')?'原表':'史料');
  add(feature.source,'原图');
  if(feature.evidence)add(feature.evidence,'补充依据');
  if(row.ioa&&layer)add(layer.crosswalk,'分类依据');
  if(jump&&project){
   const day=event?.date??row.date;
   selected=day===row.date?row:{...row,date:day};
   if(row.kind!=='homeland')seek(day<project.startDate?project.startDate:day);
   redraw();
  }
 }
 function filter(keep?:LandChange){
  selected=undefined;
  const query=find.value.toLowerCase().trim();
  const exactId=/^[rs]\d+[a-z]?$/.test(query);
  items=(layer?.rows??[]).filter(r=>matchesView(r,mode())&&project&&
   r.date<=project.endDate&&(!r.until||r.until>project.startDate)&&
   (!query||(exactId?r.feature.id.toLowerCase()===query:
    [title(r),r.feature.name,r.nation,r.feature.id,eventFor(r)?.description].join(' ').toLowerCase().includes(query))));
  const day=(r:LandChange)=>eventFor(r)?.date??r.date;
  items.sort((a,b)=>day(a).localeCompare(day(b)));
  list.replaceChildren(...items.map((r,i)=>new Option(title(r),String(i))));
  if(keep&&items.includes(keep))list.selectedIndex=items.indexOf(keep);
  else if(exactId&&items.some(eventFor))list.selectedIndex=items.findIndex(r=>!!eventFor(r));
  choose(false);redraw();
 }
 function syncLegend(fill:boolean){
  const hidden=!fill||!style.legend.length||!threeBlues(mode());
  if(blueKey.hidden!==hidden)blueKey.hidden=blueLabel.hidden=hidden;
  const label=project?.sidebar?.label??'领土变迁';
  if(blueLabel.textContent!==label)blueLabel.textContent=label;
 }
 function refresh(){
  const view=mode();
  syncLegend(true);
  select.value=view;key.textContent=explanation[view];inspect.hidden=view==='off';
  selected=undefined;find.value='';redraw();
  if(!isWestward(project))return;
  if(layer){filter();return;}
  key.textContent='正在读取历史地块…';
  task??=loadLandLayer(signal,style).then(value=>{
   if(signal.aborted)return;
   layer=value;key.textContent=explanation[mode()];filter();
  }).catch(error=>{task=undefined;if(!signal.aborted)key.textContent=error.message;});
 }
 select.addEventListener('change',()=>{if(project){project.landView=select.value as LandView;refresh();}},{signal});
 find.addEventListener('input',()=>filter(),{signal});
 list.addEventListener('change',()=>choose(true),{signal});
 prev.addEventListener('click',()=>{list.selectedIndex--;choose(true);},{signal});
 next.addEventListener('click',()=>{list.selectedIndex++;choose(true);},{signal});
 show.addEventListener('click',()=>choose(true),{signal});
 inspect.addEventListener('toggle',()=>{if(!inspect.open){selected=undefined;redraw();}},{signal});
 return {
  syncLegend,
  set(value?:HistoricalTimeline){
   project=value;
   panel.querySelector<HTMLElement>('[data-history-layers]')!.hidden=!isWestward(project);
   refresh();
  },
  flash(frame:MapState,cue?:JourneyFrame){layer?.flash?.(frame,project,cue);},
  departure(f:MapLayerDrawContext,cue:JourneyFrame){layer?.departure?.(f,project,cue);},
  clearSelection(){selected=undefined;},
  draw(ctx:RenderContext,pose:Pose,width:number,height:number,date:string,cue?:JourneyFrame){
   if(isWestward(project)&&date>=project.startDate&&date<=project.endDate)layer?.draw(ctx,pose,width,height,date,mode(),selected,false,cue);
  },
 };
}
