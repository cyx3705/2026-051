import {managementTool} from '../../b-code-共享组件/contracts/viewer-tools.js';
import {callTool,invokeTool} from '../../b-code-共享组件/contracts/tool-client.js';
import css from './module-tools.css';
import type {ToolDefinition,ModuleState} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';

type Group={id:string;label:string;tools:ToolDefinition[]};
type Directory={modes:{id:string}[];catalog:Group[];issues:{id:string;message:string}[];deferred:string[]};
type Schema={required?:string[];properties?:Record<string,{type?:string;enum?:unknown[]}>};
type Block={type:string;text?:string;mimeType?:string;data?:string};
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',className=''){
 const node=document.createElement(tag);
 node.className=className;
 node.textContent=text;
 return node;
}
function button(label:string,click:()=>void,className=''){
 const node=el('button',label,className);
 node.type='button';
 node.onclick=click;
 return node;
}
function icon(path:string){
 const ns='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');
 svg.setAttribute('aria-hidden','true');
 line.setAttribute('d',path);
 svg.append(line);
 return svg;
}
const pretty=(value:unknown)=>JSON.stringify(value,null,2);
function display(block:Block){
 if(block.type==='image'&&/^image\/(png|jpeg|webp)$/.test(block.mimeType)){
  const image=el('img');image.alt='工具返回的图片';image.src='data:'+block.mimeType+';base64,'+block.data;return image;
 }
 if(block.type==='audio'&&/^audio\/[\w.+-]+$/.test(block.mimeType)){
  const audio=el('audio');audio.controls=true;audio.src='data:'+block.mimeType+';base64,'+block.data;return audio;
 }
 const text=block.text??pretty(block);
 try{return el('pre',pretty(JSON.parse(text)));}catch{return el('pre',text);}
}

function editor(group:Group,tool:ToolDefinition,back:()=>void){
 const area=el('div','','mt-editor');
 const title=button('返回'+group.label,back,'mt-back');
 title.prepend(icon('M20 12H4m7-7-7 7 7 7'));
 const schema=tool.inputSchema as Schema;
 const required=schema.required??[];
 const fields=schema.properties??{};
 const spec=el('details');
 const summary=el('summary','参数定义 · '+Object.keys(fields).length+' 项');
 spec.append(summary,el('pre',pretty(schema)));
 const args=el('textarea');
 args.setAttribute('aria-label','调用参数 JSON');
 args.spellcheck=false;
 args.rows=5;
 args.value=pretty(Object.fromEntries(required.map(key=>[key,null])));
 const label=el('label','调用参数 · JSON');
 label.append(args);
 const choices=el('div','','mt-options');
 for(const key of required){
  for(const value of fields[key]?.enum??[]){
   const pick=button(String(value),()=>{
    try{
     const input=JSON.parse(args.value);
     if(!input||typeof input!=='object'||Array.isArray(input))throw Error('请先填写有效的 JSON 对象。');
     args.value=pretty({...input,[key]:value});
     reset();
    }catch(error){feedback.textContent=error.message;}
   });
   pick.title='设置 '+key;
   choices.append(pick);
  }
 }
 const actions=el('div','','mt-actions');
 const feedback=el('div','','mt-feedback');
 feedback.setAttribute('role','status');
 const result=el('div','','mt-result');
 const run=button('运行工具',prepare,'mt-primary');
 const cancel=button('取消',reset);
 const confirm=button('确认调用',invoke,'mt-primary');
 let pending:Record<string,unknown>|undefined;
 function reset(){
  pending=undefined;
  cancel.hidden=confirm.hidden=true;
  run.hidden=false;
  feedback.classList.remove('mt-success');
  feedback.textContent='';
 }
 args.oninput=reset;
 function prepare(){
  reset();
  try{
   const input=JSON.parse(args.value);
   if(!input||typeof input!=='object'||Array.isArray(input))throw Error('调用参数应为 JSON 对象。');
   for(const key of required){
    if(input[key]==null)throw Error('请填写必填参数 '+key);
   }
   for(const [key,value] of Object.entries(input)){
    const choices=fields[key]?.enum;
    if(choices&&!choices.includes(value))throw Error(key+' 可选值为 '+choices.join('、'));
   }
   pending=input;
   args.value=pretty(input);
   run.hidden=true;
   cancel.hidden=confirm.hidden=false;
   feedback.textContent='即将实际调用 '+tool.name+'，请核对参数和操作影响。';
  }catch(error){feedback.textContent=error.message;}
 }
 async function invoke(){
  if(!pending)return;
  const input=pending;
  reset();
  run.disabled=args.disabled=title.disabled=true;
  choices.inert=true;
  result.replaceChildren();
  feedback.textContent='正在调用…';
  try{
   const reply=await invokeTool(tool.name,input);
   feedback.classList.add('mt-success');
   feedback.textContent='调用完成';
   const blocks:Block[]=reply?.content;
   if(Array.isArray(blocks))for(const block of blocks)result.append(display(block));
   else result.append(el('pre',pretty(reply)));
  }catch(error){feedback.textContent='调用失败 · '+error.message;}
  finally{run.disabled=args.disabled=title.disabled=choices.inert=false;}
 }
 reset();
 actions.append(run,cancel,confirm);
 area.append(title,el('small',group.label),el('h1',tool.name),el('p',tool.description),spec,choices,label,actions,feedback,result);
 return area;
}

export function mount(root:HTMLElement){
 root.classList.add('mt');
 const heading=el('h1','模块工具');
 const header=el('div','','mt-heading'),status=el('span','正在连接','mt-sync');
 const refresh=button('刷新',()=>void update(true),'mt-refresh');
 refresh.prepend(icon('M20 10a8 8 0 1 0-1 6M20 4v6h-6'));
 const manager=el('div','','mt-manager');
 manager.hidden=true;
 const manage=button('模块管理',()=>{
  manager.hidden=!manager.hidden;
  sessionStorage.setItem('nomos.manager',manager.hidden?'0':'1');
  heading.textContent=manager.hidden?'模块工具':'模块管理';
  manage.textContent=manager.hidden?'模块管理':'返回工具';
  if(selected)close();
  browser.hidden=!manager.hidden;
  if(!manager.hidden&&snapshot)void showModules();
 },'mt-refresh');
 header.append(heading,status,manage,refresh);
 const alert=el('div','','mt-warn');
 alert.hidden=true;
 const browser=el('div','','mt-browser'),groups=el('nav','','mt-groups');
 groups.setAttribute('aria-label','模块分类');
 const picker=el('select','','mt-picker');
 picker.setAttribute('aria-label','选择模块分类');
 const search=el('input');
 search.type='search';
 search.placeholder='搜索所有模块和工具';
 search.setAttribute('aria-label','搜索工具');
 const bar=el('div','','mt-search');
 bar.append(icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6'),search);
 const results=el('div','','mt-results');
 const list=el('div','','mt-list');
 const caption=el('div','','mt-caption');
 caption.setAttribute('aria-live','polite');
 list.append(caption,results);
 browser.append(bar,groups,picker,list);
 const detail=el('div','','mt-detail');
 detail.hidden=true;
 root.replaceChildren(el('style',css),header,alert,browser,detail,manager);
 // The mode id is the only category key, including after a hot replacement.
 const selectionKey='nomos.tools.module';
 let selection=sessionStorage.getItem(selectionKey)??'',catalog:Group[]=[],snapshot='',loading=false;
 let matches:Group[]=[];
 function choose(id:string){
  selection=id;
  sessionStorage.setItem(selectionKey,id);
  showCategory(id);
 }
 picker.onchange=()=>choose(picker.value);
 let selected:{id:string;name:string;source:HTMLButtonElement;definition:string}|undefined;
 function close(){
  detail.hidden=true;
  detail.replaceChildren();
  browser.hidden=false;
  if(selected?.source.isConnected)selected.source.focus({preventScroll:true});
  else search.focus();
  selected=undefined;
 }
 let checking=false;
 async function showModules(){
  if(checking)return;
  checking=true;
  try{
   const items=await callTool<ModuleState[]>(managementTool,{action:'list'});
   const expanded=new Set(Array.from(manager.querySelectorAll<HTMLDetailsElement>('details[open]'),d=>d.dataset.module));
   function render(item:ModuleState,parent?:ModuleState){
    const row=el('div','',parent?'mt-component':'mt-module');
    const name=el('div');
    const group=!parent&&catalog.find(m=>m.id===item.id);
    if(group){
     const link=button(item.label,()=>{
      search.value='';
      manage.click();
      draw();
      choose(item.id);
     },'mt-link');
     link.title='查看'+item.label+'的工具';
     name.append(link);
    }else name.append(el('strong',item.label));
    name.append(el('small',item.id));
    const paused=!!parent&&!parent.enabled;
    const pending=item.deferred||(item.enabled&&!paused)!==item.mounted;
    const state=el('span',item.deferred?'等待空闲':pending?'等待切换':paused&&item.enabled?'随模块停用':item.mounted?'已启用':'已停用');
    const toggle=button(item.enabled?'停用':'启用',async()=>{
     toggle.disabled=true;
     try{
      await callTool(managementTool,{action:item.enabled?'disable':'enable',id:parent?.id??item.id,component:parent?item.id:undefined});
      state.textContent='正在切换';
      setTimeout(()=>void showModules(),350);
     }catch(e){state.textContent=e.message;toggle.disabled=false;}
    },'mt-refresh');
    toggle.setAttribute('aria-label',toggle.textContent+' '+item.label);
    toggle.disabled=paused;
    row.append(name,state,toggle);
    return row;
   }
   const rows=items.flatMap(item=>{
    const row=render(item);
    if(!item.components?.length)return [row];
    const group=el('details','','mt-components');
    group.dataset.module=item.id;
    group.open=expanded.has(item.id);
    const count=item.components.filter(m=>m.mounted).length;
    group.append(el('summary','内部组件 · 已启用 '+count+' / '+item.components.length),...item.components.map(child=>render(child,item)));
    return [row,group];
   });
   const scroll=manager.scrollTop;
   manager.replaceChildren(el('p','启停影响此宿主的所有窗口。停用模块会保留内部组件开关。运行中的任务结束后自动切换。'),...rows);
   manager.scrollTop=scroll;
  }catch(e){manager.replaceChildren(el('p',e.message));}
  finally{checking=false;}
 }
 function draw(){
  const q=search.value.trim().toLowerCase();
  matches=catalog.flatMap(m=>{
   if(!q||[m.label,m.id].some(value=>value.toLowerCase().includes(q)))return [m];
   const tools=m.tools.filter(t=>[t.name,t.description].some(value=>value.toLowerCase().includes(q)));
   return tools.length?[{...m,tools}]:[];
  });
  const offset=groups.scrollTop;
  groups.replaceChildren(el('small','模块分类 · '+matches.length));
  picker.replaceChildren();
  for(const group of matches){
   const {id,label,tools}=group;
   const choice=button('',()=>choose(id));
   choice.dataset.module=id;
   choice.append(el('span',label),el('b',String(tools.length)));
   groups.append(choice);
   picker.add(new Option(label+' · '+tools.length+' 个工具',id));
  }
  groups.scrollTop=offset;
  picker.disabled=!matches.length;
  showCategory(matches.some(m=>m.id===selection)?selection:matches[0]?.id);
 }
 function showCategory(id?:string){
  const group=matches.find(m=>m.id===id);
  for(const choice of groups.querySelectorAll('button')){
   const active=choice.dataset.module===id;
   choice.setAttribute('aria-pressed',String(active));
   if(active)choice.scrollIntoView({block:'nearest'});
  }
  picker.value=id??'';
  results.replaceChildren();
  results.scrollTop=0;
  if(!group){
   caption.textContent=search.value?'没有匹配的分类或工具':'当前没有可用模块';
   return;
  }
  caption.replaceChildren(el('strong',group.label),el('span',group.id),el('b',group.tools.length+' 个工具'));
  if(!group.tools.length)results.append(el('p','该模块没有公开工具。'));
  for(const tool of group.tools){
   const row=button('',()=>{
    selected={id:group.id,name:tool.name,source:row,definition:JSON.stringify(tool)};
    detail.replaceChildren(editor(group,tool,close));
    detail.hidden=false;
    browser.hidden=true;
    detail.scrollTop=0;
    detail.querySelector('button')?.focus();
   },'mt-tool');
   row.append(el('code',tool.name),el('span',tool.description),icon('M9 5l7 7-7 7'));
   row.title=tool.description;
   results.append(row);
  }
 }
 search.oninput=draw;
 async function update(force=false){
  if(loading||root.hidden||document.hidden)return;
  loading=refresh.disabled=true;
  try{
   const response=await fetch(force?'/modes?tools':'/modes?snapshot&tools',{cache:'no-store'});
   if(!response.ok)throw Error('HTTP '+response.status);
   const data:Directory=await response.json();
   if(!Array.isArray(data.catalog))throw Error('宿主未提供工具目录');
   const next=JSON.stringify([data.catalog,data.issues,data.deferred]);
   status.textContent=data.catalog.reduce((n,m)=>n+m.tools.length,0)+' 个工具 · 已同步';
   status.classList.remove('offline');
   alert.textContent=[...data.issues.map(i=>i.id+' · '+i.message),...data.deferred.map(id=>id+' · 等待任务结束后更新')].join('\n');
   alert.hidden=!alert.textContent;
   if(snapshot===next)return;
   catalog=data.catalog;
   if(!catalog.some(m=>m.id===selection))selection=catalog[0]?.id??'';
   snapshot=next;
   if(selected){
    const now=catalog.find(m=>m.id===selected.id)?.tools.find(t=>t.name===selected.name);
    if(JSON.stringify(now)!==selected.definition)close();
   }
   draw();
  }catch(error){
   status.textContent='未同步';status.classList.add('offline');
   alert.hidden=false;alert.textContent=error.message+'，请刷新重试。';
  }finally{
   loading=refresh.disabled=false;
   if(!manager.hidden)void showModules();
  }
 }
 if(sessionStorage.getItem('nomos.manager')==='1')manage.click();
 const timer=setInterval(()=>void update(),4000);
 window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
 return ()=>void update();
}
