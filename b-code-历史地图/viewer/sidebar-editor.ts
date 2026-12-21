import {callTool} from '../../b-code-共享组件/contracts/tool-client.js';
import {historyTools} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import {paragraph,sidebarAt,sidebarTextLimit,type HistorySidebar,type SidebarFlag} from '../contracts/history-sidebar.js';
import {journeyAt,journeyTime} from '../contracts/journey.js';
import {westwardId} from '../contracts/westward.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import {drawSidebarFlag,drawSidebarText} from './history-caption.js';
import {prepareSidebar} from './sidebar-assets.js';
import {readPicture} from './inset.js';

function storageKey(t:HistoricalTimeline){
 // The original westward project shipped with the working title in its storage key.
 const westward=t.topicId===westwardId&&t.direction?.home==='USA'&&t.title==='昭昭天命';
 return 'nomos.sidebar.v1.'+JSON.stringify([t.direction?.home,westward?'美国西进':t.topicId??t.title,t.startDate,t.endDate]);
}
export async function restoreSidebar(t:HistoricalTimeline){
 if(!t.sidebar)return;
 try{
  const saved=localStorage.getItem(storageKey(t));
  if(saved)t.sidebar=await prepareSidebar(JSON.parse(saved));
 }catch{return '无法读取本机右栏，已使用项目原稿。';}
}

export function mountSidebar(panel:HTMLElement,t:HistoricalTimeline,original:HistorySidebar|undefined,
 signal:AbortSignal,pause:()=>void,position:()=>number,seek:(time:number)=>void){
 const open=panel.querySelector<HTMLButtonElement>('[data-edit-sidebar]')!;
 open.hidden=!original||!t.shots;
 if(open.hidden)return;
 const box=panel.querySelector<HTMLDialogElement>('[data-sidebar]')!;
 const section=box.querySelector<HTMLSelectElement>('[data-section]')!;
 const select=box.querySelector<HTMLSelectElement>('[data-record]')!;
 const fields=box.querySelector<HTMLElement>('[data-fields]')!;
 const status=box.querySelector<HTMLElement>('[role=status]')!;
 const input=box.querySelector<HTMLInputElement>('footer input')!;
 const save=box.querySelector<HTMLButtonElement>('[data-save]')!;
 const reads=t.shots!.filter(s=>s.phase==='read'&&s.entry);
 let version=0;
 let collect:(reset:boolean)=>HistorySidebar;
 function field(name:string,value:string,max:number,rows=1){
  const label=document.createElement('label');
  const control=rows===1?document.createElement('input'):document.createElement('textarea');
  if(control instanceof HTMLTextAreaElement)control.rows=rows;
  control.value=value;if(max)control.maxLength=max;
  label.append(name,control);fields.append(label);
  return ()=>control.value.trim();
 }
 function refresh(){
  const data=t.sidebar!,cue=journeyAt(t,position())!;
  const {period,flag}=sidebarAt(data,cue.date);
  select.parentElement!.hidden=section.value==='heading';
  const options=section.value==='events'?reads.map(s=>new Option(s.date+' '+s.heading,s.ids[0],false,s===cue.shot)):
   section.value==='periods'?data.periods.map(p=>new Option(p.from+' '+p.title,p.from,false,p===period)):
   data.flags.map(f=>new Option(f.from,f.from,false,f===flag));
  select.replaceChildren(...options);
  edit();
 }
 function edit(){
  version++;
  const data=t.sidebar!,key=select.value;
  fields.replaceChildren();save.disabled=false;
  let hint='';
  if(section.value==='periods'){
   const p=data.periods[select.selectedIndex],title=field('小标题',p.title,10);
   const body=field('正文',p.text,0,3);
   const canvas=document.createElement('canvas');
   canvas.width=276;canvas.height=96;canvas.className='sidebar-text-preview';
   canvas.setAttribute('aria-label','右栏自动换行预览');
   const preview=document.createElement('p');
   preview.textContent='右栏预览';
   fields.append(preview,canvas);
   const ctx=canvas.getContext('2d')!;
   function update(){
    const text=paragraph(body()),count=[...text].length;
    ctx.clearRect(0,0,276,96);
    save.disabled=!count||count>sidebarTextLimit;
    status.textContent=count+' / '+sidebarTextLimit+' 字。'+(count>sidebarTextLimit?'请精简正文，内容未截断。':
     !count?'请填写正文。':'正文自动换行，最多三行。保存到此浏览器，导出时同步使用。');
    if(!save.disabled)drawSidebarText(ctx,text,0,16);
   }
   fields.querySelector('textarea')!.oninput=update;
   update();
   collect=reset=>{
    const value=reset?original!.periods.find(x=>x.from===key):{from:key,title:title(),text:paragraph(body())};
    if(!value)throw Error('原稿中没有该分期');
    return {...data,periods:data.periods.map(x=>x===p?value:x)};
   };
  }else if(section.value==='flags'){
   const f=data.flags[select.selectedIndex];
   let flag:SidebarFlag=f;
   const canvas=document.createElement('canvas'),file=document.createElement('input');
   canvas.width=228;canvas.height=120;
   file.type='file';file.accept='image/png,image/jpeg,image/webp';file.setAttribute('aria-label','替换旗帜');
   fields.append(canvas,file);
   const ctx=canvas.getContext('2d')!;
   drawSidebarFlag(ctx,f);
   hint='选择 PNG、JPEG 或 WebP。按原比例居中，持续到下一次换旗。';
   file.onchange=async()=>{
    const source=file.files?.[0];
    if(!source)return;
    const request=++version;
    save.disabled=true;
    try{
     const next:SidebarFlag={from:key,kind:'image',src:await readPicture(source)};
     await prepareSidebar({...data,flags:[next]});
     if(request!==version)return;
     flag=next;ctx.clearRect(0,0,228,120);drawSidebarFlag(ctx,flag);
     status.textContent='已加载旗帜，保存后生效。';
    }catch(e){if(request===version)status.textContent=(e as Error).message;}
    finally{if(request===version)save.disabled=false;}
   };
   collect=reset=>{
    const value=reset?original!.flags.find(x=>x.from===key):flag;
    if(!value)throw Error('原稿中没有该旗帜分期');
    return {...data,flags:data.flags.map(x=>x===f?value:x)};
   };
  }else if(section.value==='events'){
   const shot=reads[select.selectedIndex];
   const prev=data.events?.find(x=>x.id===key&&x.date===shot.date);
   const title=field('标题',prev?.title??shot.heading,18);
   const detail=field('正文',prev?.detail??shot.entry!.detail??'',96,5);
   hint='标题最多 18 字，正文最多 96 字。只修改右栏的这一条事件。';
   collect=reset=>{
    const events=(data.events??[]).filter(x=>x.id!==key);
    const value=reset?original!.events?.find(x=>x.id===key):{id:key,date:shot.date,title:title(),detail:detail()};
    if(value)events.push(value);
    return {...data,events};
   };
  }else{
   const title=field('片名',data.title??t.title,12),label=field('栏目名',data.label,10);
   collect=reset=>({...data,title:reset?original!.title:title(),label:reset?original!.label:label()});
  }
  if(section.value!=='periods')status.textContent=hint+'保存到此浏览器，视频导出沿用已保存的内容。';
 }
 async function apply(next:HistorySidebar,time:number,reset=false){
  const request=++version;
  const checked=await callTool<{sidebar:HistorySidebar}>(historyTools.sidebar,{sidebar:next},signal);
  next=(await prepareSidebar(checked.sidebar))!;
  if(request!==version||signal.aborted)return;
  if(reset)localStorage.removeItem(storageKey(t));
  else localStorage.setItem(storageKey(t),JSON.stringify(next));
  t.sidebar=next;box.close();seek(time);
 }
 function button(selector:string,action:()=>void|Promise<void>){
  box.querySelector<HTMLButtonElement>(selector)!.addEventListener('click',async()=>{
   try{await action();}catch(e){status.textContent='未保存。'+(e as Error).message;}
  },{signal});
 }
 function commit(reset:boolean){
  const cue=journeyAt(t,position())!,key=select.value;
  let time=position();
  if(section.value==='events'){
   const shot=reads[select.selectedIndex];
   time=(shot.end-1)/t.fps;
  }else if(section.value!=='heading'){
   const {flag,period}=sidebarAt(t.sidebar!,cue.date);
   if(key!==(section.value==='flags'?flag:period)?.from)time=journeyTime(t,key);
  }
  return apply(collect(reset),time);
 }
 open.addEventListener('click',()=>{pause();refresh();box.showModal();},{signal});
 section.addEventListener('change',refresh,{signal});
 select.addEventListener('change',edit,{signal});
 button('[data-cancel]',()=>box.close());
 button('[data-save]',()=>commit(false));
 button('[data-revert]',()=>commit(true));
 button('[data-defaults]',async()=>{
  if(confirm('清除此项目在本机保存的右栏改动并恢复原稿？'))await apply(original!,position(),true);
 });
 button('[data-download]',()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(t.sidebar,null,2)+'\n'],{type:'application/json'}));
  link.download='sidebar.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 });
 button('[data-upload]',()=>input.click());
 input.addEventListener('change',async()=>{
  const file=input.files?.[0];input.value='';
  if(!file)return;
  try{
   if(file.size>4*1024*1024)throw Error('右栏文件超过 4 MB');
   const next=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
   if(!signal.aborted&&box.open&&confirm('用导入的右栏替换本机保存的内容？'))await apply(next,position());
  }catch(e){status.textContent='未导入。'+(e as Error).message;}
 },{signal});
 box.addEventListener('close',()=>{version++;fields.replaceChildren();},{signal});
 signal.addEventListener('abort',()=>{version++;box.close();fields.replaceChildren();},{once:true});
}
