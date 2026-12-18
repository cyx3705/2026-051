import {eventLetters,eventSwapFraction,eventSwapSeconds,journeyAt,type HistoryShot,type JourneyFrame} from '../contracts/journey.js';
import type {LandView,HistoricalTimeline,HistoricalEvent} from '../contracts/project.js';
import {eventSlots} from './history-caption.js';
import type {EventImage} from '../../b-code-共享组件/media/src/engine-types.js';
import {readPicture,type Inset} from './inset.js';

type ArtIndex=Map<HistoryShot,HistoricalEvent['illustration']>;
export function eventIllustrations(t?:HistoricalTimeline):ArtIndex{
 const records=new Map(t?.events?.filter(e=>e.illustration).map(e=>[e.id,e]));
 const index:ArtIndex=new Map();
 for(const shot of t?.shots??[]){
  const event=records.get(shot.ids[0]);
  if(shot.phase==='read'&&event?.date===shot.date)index.set(shot,event.illustration);
 }
 return index;
}

export function archiveInset(shot:HistoryShot,art?:ArtIndex):Inset|undefined{
 const image=art?.get(shot);
 if(!image)return;
 const letter=eventLetters[shot.entry?.pin?.slot??-1];
 return {title:(letter?letter+'  ':'')+image.title,caption:image.caption,source:{kind:'archive',sha256:image.sha256}};
}

// A scan can stay up across readings, but never outlive its letter. Resolve
// from the current slots on each seek, without a mutable "last picture".
export function cueInset(cue:JourneyFrame|undefined,mode:LandView,images:EventImage[]=[],fill=true,art?:ArtIndex){
 if(!cue)return;
 const current=historyInset(cue.shot,mode,images,fill);
 if(current||!art?.size)return current;
 const visible=eventSlots(cue);
 for(const s of [...cue.rows,...(cue.outgoing?[cue.outgoing]:[])]){
  if(!visible.some(v=>v.shot===s))continue;
  if(s!==cue.shot&&historyInset(s,mode,images,fill))return;
  const item=archiveInset(s,art);
  if(item)return item;
 }
}

// MODE-HISTORY-062. The single window changes owners at a reading boundary
// or at its ABC handover. Coalesce adjacent spans before computing fades.
export function insetTrack(t:HistoricalTimeline,mode:LandView,images:EventImage[]|undefined,fill:boolean,art:ArtIndex){
 const spans:{start:number;end:number;item:Inset}[]=[];
 const {fps}=t;
 for(const shot of t.shots??[]){
  const swap=shot.start+Math.ceil(eventSwapFraction*Math.min(eventSwapSeconds*fps,(shot.end-shot.start)*.75));
  for(const start of [shot.start,swap]){
   if(start>=shot.end)continue;
   const item=cueInset(journeyAt(t,start/fps),mode,images,fill,art);
   if(!item)continue;
   const end=start===shot.start?Math.min(swap,shot.end):shot.end;
   const last=spans.at(-1);
   if(last?.end===start&&last.item.source.kind===item.source.kind&&
    (item.source.kind!=='archive'?start===swap:last.item.source.kind==='archive'&&
     last.item.source.sha256===item.source.sha256&&last.item.title===item.title)){
    last.end=end;
   }else spans.push({start,end,item});
  }
 }
 return (cue?:JourneyFrame):Inset|undefined=>{
  if(!cue)return;
  const frame=cue.shot.start+Math.round(cue.elapsed*fps);
  const span=spans.find(s=>s.start<=frame&&frame<s.end);
  if(!span)return;
  const {start,end,item}=span;
  const limit=(end-start-1)/3;
  if(limit<1)return item;
  const u=Math.min(1,(frame-start)/Math.min(limit,.42*fps),(end-1-frame)/Math.min(limit,.48*fps));
  return {...item,opacity:u*u*(3-2*u)};
 };
}

// These are dated photographs of the map. The surrounding timeline can move
// through several months while the audience is reading a single event.
export function historyInset(shot:HistoryShot|undefined,mode:LandView,images:EventImage[]=[],fill=true):Inset|undefined{
 if(!shot||shot.phase!=='read')return;
 const event=shot.ids[0],date=shot.date;
 const picture=images.find(i=>i.event===event);
 if(picture)return {title:picture.title,source:{kind:'image',src:picture.src}};
 if(!fill||mode!=='changes'&&mode!=='frontiers'||!event?.startsWith('westward-'))return;
 const id=event.slice(9);
 const still=(title:string,caption:string,lon:number,lat:number,heightKm:number,pitch:number,bearing:number):Inset=>
  ({title,caption,source:{kind:'camera',date,lon,lat,heightKm,pitch,bearing}});
 if(['st-croix','aroostook','maine'].includes(id))
  return still('缅因北部',id==='maine'?'英美按条约划分争议地':'美方主张北侧高地，英方主张南侧高地',-68.94,46.88,430,12,0);
 if(id==='oregon'||id.startsWith('oregon-')){
  if(id==='oregon')return still('俄勒冈条约','陆界沿北纬 49° 向西，温哥华岛归英',-123.6,49.3,690,14,0);
  const text=id==='oregon-basin'?'美方主张扩及哥伦比亚河上游':
   date<'1845-03-04'?'美方声明的最低范围达北纬 51°':'美方主张整个俄勒冈地区';
  return still('俄勒冈地区',text,-121.8,48.55,1750,10,0);
 }
 if(['san-juan-channels','pig-war','san-juan-camps','washington-arbitration','san-juan'].includes(id))
  return still('圣胡安群岛',id==='san-juan'?'仲裁采纳哈罗海峡线，群岛归美':'美方主张哈罗海峡，英方主张罗萨里奥海峡',
   -123.02,48.56,78,14,-9);
 if(id==='lynn-canal')return still('林恩湾北端','山口及河谷临时划界，最终界线尚未确定',-135.57,59.38,124,18,6);
}

// Keep one future automatic inset warm within the requested slice.
// The normal display path awaits the same cached promise and retries a failed preload.
export function insetLookahead(shots:HistoryShot[],range:{first:number;end:number},fps:number,
 mode:LandView,images:EventImage[]|undefined,fill:boolean,art?:ArtIndex){
 const cameras=shots.flatMap(shot=>{
  if(shot.start<range.first||shot.start>=range.end)return [];
  const item=historyInset(shot,mode,images,fill)??archiveInset(shot,art);
  return item&&item.source.kind!=='image'?[{at:shot.start,item}]:[];
 });
 let next=0,started=-1;
 return (frame:number)=>{
  while(next<cameras.length&&cameras[next].at<=frame)next++;
  const upcoming=cameras[next];
  if(!upcoming||next===started||upcoming.at-frame>fps*12)return;
  started=next;
  return upcoming.item;
 };
}

export function mountEventImages(panel:HTMLElement,signal:AbortSignal,redraw:()=>void,jump:(shot:HistoryShot)=>void){
 const box=panel.querySelector<HTMLElement>('[data-insert]')!;
 const select=box.querySelector<HTMLSelectElement>('select')!;
 const file=box.querySelector<HTMLInputElement>('input[type=file]')!;
 const title=box.querySelector<HTMLInputElement>('input[type=text]')!;
 const remove=box.querySelector<HTMLButtonElement>('[data-remove-image]')!;
 const choose=box.querySelector<HTMLButtonElement>('[data-add-image]')!;
 const status=box.querySelector<HTMLElement>('[role=status]')!;
 const archive=box.querySelector<HTMLElement>('[data-archive]')!;
 const link=archive.querySelector('a')!;
 let art:ArtIndex=new Map();
 const images=new Map<string,EventImage>();
 const shots=new Map<string,HistoryShot>();
 let generation=0;
 function refresh(){
  const image=images.get(select.value);
  const record=art.get(shots.get(select.value)!);
  archive.hidden=!record;
  if(record){
   archive.querySelector('span')!.textContent=record.title+' · '+record.caption;
   link.textContent=record.credit+' ↗';
   link.href=record.source;
  }else link.removeAttribute('href');
  title.value=image?.title??'';
  title.disabled=remove.disabled=!image;
  choose.textContent=image||record?'替换图片':'插入图片';
  status.textContent=image?'已插入。移除后恢复原画面，关闭项目后清除。':record?
   '自动使用事件场史料图。替换仅对本次项目生效。':'支持 PNG、JPEG、WebP。插图随本次导出，关闭项目后清除。';
 }
 select.addEventListener('change',()=>{
  refresh();
  const shot=shots.get(select.value);
  if(shot)jump(shot);
 },{signal});
 title.addEventListener('input',()=>{
  const image=images.get(select.value);
  if(image){image.title=title.value;redraw();}
 },{signal});
 remove.addEventListener('click',()=>{
  generation++;images.delete(select.value);refresh();redraw();
 },{signal});
 choose.addEventListener('click',()=>{
  const shot=shots.get(select.value);
  if(shot){jump(shot);file.click();}
 },{signal});
 file.addEventListener('change',async()=>{
  const src=file.files?.[0],event=select.value;
  file.value='';
  if(!src||!event)return;
  const version=++generation;
  try{
   const data=await readPicture(src);
   if(signal.aborted||version!==generation)return;
   let total=data.length;
   for(const row of images.values())if(row.event!==event)total+=row.src.length;
   if(total>10*1024*1024)throw Error('本次插图总量过大，请缩小图片后重试。');
   images.set(event,{event,title:images.get(event)?.title??'',src:data});
   if(select.value===event)refresh();
   redraw();
  }catch(e){if(!signal.aborted&&version===generation)status.textContent='无法插入图片。'+(e as Error).message;}
 },{signal});
 return {
  set(list:HistoryShot[]=[],index:ArtIndex=new Map()){
   art=index;
   generation++;images.clear();shots.clear();
   for(const shot of list)if(shot.phase==='read')shots.set(shot.ids[0],shot);
   box.hidden=!shots.size;
   select.replaceChildren(...Array.from(shots,([id,shot])=>new Option(shot.date+' '+shot.heading+(art.has(shot)?'  · 有图':''),id)));
   refresh();
  },
  follow(shot?:HistoryShot){
   const id=shot?.ids[0];
   if(id&&shots.has(id)&&select.value!==id){select.value=id;refresh();}
  },
  list:()=>Array.from(images.values()),
 };
}
