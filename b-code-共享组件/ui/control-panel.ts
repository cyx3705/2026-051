import {viewPresets} from '../contracts/view-presets.js';
import {callTool} from '../contracts/tool-client.js';
import {managementTool} from '../contracts/viewer-tools.js';
import {PANEL_CHANNEL,PANEL_VERSION} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {PanelCommand,PanelPage,ViewerSnapshot,ViewerSettings,ModePanelPage} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {controls} from '../contracts/viewer-controls.js';
import {controlWidget} from './control-widget.js';
import {node,section,status} from './panel-elements.js';
const fieldWidgets:{key:keyof ViewerSettings;widget:ReturnType<typeof controlWidget>}[]=[];

const root=document.getElementById('pages')!,tabs=document.getElementById('tabs')!,notice=document.getElementById('notice')!,connection=document.getElementById('connection')!;
let current:ViewerSnapshot|undefined,page:PanelPage='home',serial=0,noticeTimer:ReturnType<typeof setTimeout>;
const send=(message:object)=>parent.postMessage({channel:PANEL_CHANNEL,version:PANEL_VERSION,...message},location.origin);
function tell(message:string){notice.textContent=message;notice.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.hidden=true,6500);}
function perform(command:PanelCommand){send({type:'command',id:++serial,command});}
type PanelExtension={id:string;label:string;entry:string};
const extensions:PanelExtension[]=await fetch('/modes').then(r=>r.json()).then(r=>r.panels??[]).catch(()=>[]);
const pages=[['home','地图工作台'],...extensions.map(p=>[p.id,p.label])];
const builtInCount=pages.length;
function field(parent:HTMLElement,key:keyof ViewerSettings){
 const widget=controlWidget(controls.find(c=>c.key===key)!,value=>perform({kind:'setting',key,value} as PanelCommand));
 fieldWidgets.push({key,widget});parent.append(widget.element);
}
function fields(parent:HTMLElement,keys:(keyof ViewerSettings)[]){const n=node('div',undefined,'fields');keys.forEach(k=>field(n,k));parent.append(n);}
function shortcut(parent:HTMLElement,title:string,target:PanelPage){const b=node('button',title);b.onclick=()=>activate(target);parent.append(b);}

const panels=new Map<PanelPage,HTMLElement>();
function addPages(items:string[][]){for(const [id,title] of items){const button=node('button',title);button.id='tab-'+id;button.setAttribute('role','tab');button.setAttribute('aria-controls','page-'+id);button.onclick=()=>activate(id);tabs.append(button);const panel=node('article');panel.id='page-'+id;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);panel.hidden=true;panels.set(id,panel);root.append(panel);}
}
addPages(pages);
const home=panels.get('home')!;
home.append(node('div','YOUR WORLD, AT A GLANCE','lead'),node('h1','地图工作台'),node('p','常用操作集中在这里，与各功能页保持同步。'));
field(section(home,'相图设置'),'phaseShift');

fields(home,['bendStrength','fractalIntensity','sourceStrength','contourDetail']);
const prediction=node('select');
prediction.setAttribute('aria-label','高程预测');
prediction.onchange=()=>perform({kind:'setting',key:'terrainPrediction',value:prediction.value||false});
section(home,'高程预测').append(prediction);
const presets=section(home,'视角');
for(const {name,title} of viewPresets){
 const b=node('button',title);b.onclick=()=>perform({kind:'action',name});presets.append(b);
}
const shortcuts=section(home,'更多工具');shortcuts.classList.add('shortcuts');const links=node('div',undefined,'row');for(const [id,title] of pages.filter(([id])=>id!=='home'))shortcut(links,title,id);shortcuts.append(links);
if(!extensions.some(p=>p.id==='tools')){
 const restore=node('button','恢复模块管理');
 restore.onclick=async()=>{
  restore.disabled=true;
  try{await callTool(managementTool,{action:'enable',id:'tools'});tell('正在恢复模块管理');}
  catch(error){restore.disabled=false;tell(error.message);}
 };
 links.append(restore);
}
const refreshers=new Map<string,Promise<()=>void>>();
const painters=new Map<string,(s:ViewerSnapshot)=>void>();
function showExtension(panel:PanelExtension){
 let refresh=refreshers.get(panel.id);
 if(!refresh){
  refresh=import(panel.entry).then(module=>{
   const sync=module.mount(panels.get(panel.id)!,tell,perform);
   if(typeof sync?.paint==='function'){
    painters.set(panel.id,sync.paint);
    return ()=>{if(current)sync.paint(current);};
   }
   return sync??(()=>{});
  });
  refreshers.set(panel.id,refresh!);
 }
 void refresh!.then(run=>run()).catch(error=>{refreshers.delete(panel.id);tell(error.message);});
}
function activate(id:PanelPage,notify=true){
 if(!panels.has(id))return;page=id;for(const [key,p] of panels)p.hidden=key!==id;
 const extension=extensions.find(p=>p.id===id);
 if(extension)showExtension(extension);
 const frame=panels.get(id)?.querySelector('iframe');
 if(frame?.dataset.src&&!frame.hasAttribute('src'))frame.src=frame.dataset.src;
 tabs.querySelectorAll<HTMLButtonElement>('button').forEach(b=>{const selected=b.id==='tab-'+id;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});
 document.getElementById('tab-'+id)?.scrollIntoView({block:'nearest',inline:'nearest'});
 root.scrollTop=0;if(notify){target=id;send({type:'tab',page:id})};if(current)paint(current);
}
document.getElementById('panelClose')!.onclick=()=>send({type:'close'});
const bar=document.getElementById('panelBar')!;
let drag:{x:number;y:number}|null=null;
bar.addEventListener('pointerdown',e=>{if(e.button!==0||(e.target as HTMLElement).closest('button'))return;drag={x:e.screenX,y:e.screenY};bar.setPointerCapture(e.pointerId);});
bar.addEventListener('pointermove',e=>{if(!drag)return;send({type:'move',dx:e.screenX-drag.x,dy:e.screenY-drag.y});drag={x:e.screenX,y:e.screenY};});
for(const name of ['pointerup','pointercancel','lostpointercapture'])bar.addEventListener(name,()=>drag=null);
tabs.addEventListener('keydown',e=>{const keys=['ArrowLeft','ArrowRight','Home','End'];if(!keys.includes(e.key))return;e.preventDefault();const index=pages.findIndex(([id])=>id===page),next=e.key==='Home'?0:e.key==='End'?pages.length-1:(index+(e.key==='ArrowRight'?1:-1)+pages.length)%pages.length;activate(pages[next][0]);document.getElementById('tab-'+page)!.focus();});
window.addEventListener('keydown',e=>{if(e.key==='Escape')send({type:'close'});});
function paint(s:ViewerSnapshot){
 for(const {key,widget} of fieldWidgets)widget.sync(s.settings[key],key==='paperLightness'&&(!s.gpu||s.settings.mapStyle==='natural'));
 painters.get(page)?.(s);
 for(const el of root.querySelectorAll<HTMLElement>('[data-text]')){
  const key=el.dataset.text!;
  el.textContent=key==='比例尺'?s.camera.scale.toFixed(1)+' m/px':s.text[key]??'—';
 }
 if(!prediction.length)prediction.add(new Option('关闭',''));
 for(const n of s.predictions)if(![...prediction.options].some(o=>o.value===n))prediction.add(new Option(n,n));
 prediction.value=s.settings.terrainPrediction||'';
}
function renderPages(items:ModePanelPage[]){
 for(const [id] of pages.splice(builtInCount)){
  document.getElementById('tab-'+id)?.remove();panels.get(id)?.remove();panels.delete(id);
 }
 const extra=items.map(p=>[p.id,p.label]);pages.push(...extra);addPages(extra);
 for(const item of items)if(item.src&&item.src.startsWith('/modes/')){
  const frame=node('iframe');frame.title=item.label;frame.dataset.src=item.src;
  frame.style.cssText='display:block;width:100%;height:calc(100dvh - 104px);border:0';
  panels.get(item.id)!.append(frame);
 }
 for(const item of items)for(const card of item.cards){
  const host=section(panels.get(item.id)!,card.title);
  if(card.text)host.append(node('p',card.text));
  for(const action of card.actions??[]){
   const button=node('button',action.label);
   button.onclick=()=>send({type:'action',page:item.id,card:card.id,id:action.id});
   host.append(button);
  }
 }
}
let revision=0,target='home';
window.addEventListener('message',e=>{
 const m=e.data;
 if(e.origin!==location.origin||e.source!==parent||m?.channel!==PANEL_CHANNEL||m.version!==PANEL_VERSION)return;
 if(m.type==='directory')window.dispatchEvent(new Event('nomos:directory'));
 if(m.type==='result'&&!m.ok)tell(m.error);
 if(m.type==='page'){target=m.page;activate(target,false);}
 if(m.type!=='state'||m.revision<=revision)return;
 revision=m.revision;connection.hidden=true;
 current={...current,...m.snapshot};
 if(m.snapshot.pages){
  renderPages(current!.pages);
  activate(panels.has(target)?target:'home',false);
 }else paint(current!);
});
activate('home',false);
send({type:'ready'});
