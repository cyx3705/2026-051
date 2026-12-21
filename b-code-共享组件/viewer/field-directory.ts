import {viewerLayers,overlayDisabled} from '../contracts/panel-overlays.js';
import {controls} from '../contracts/viewer-controls.js';
import type {ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';

type FieldKey=keyof typeof viewerLayers;
type Directory=NonNullable<NonNullable<ViewerSnapshot['fieldCatalog']>['fieldDirectory']>;
type Entry=Directory[number]['fields'][number]&{key?:FieldKey};
type Preview=ReturnType<typeof import('./field-preview.js').createFieldPreview>;
const storageKey='nomos.map.subscriptions.v1';
function readSubscriptions(available:Entry[]):string[]{
 try{
  const saved=JSON.parse(localStorage.getItem(storageKey)??'null');
  // Early subscriptions used render layer names. Resolve those using the
  // registry, preserving explicit empty lists, order and unknown IDs.
  if(Array.isArray(saved)&&saved.every(id=>typeof id==='string')){
   return [...new Set<string>(saved.map(id=>available.find(f=>f.id===id)?.id??
    available.find(f=>f.layer===(id==='regions'?'borders':id))?.id??id))];
  }
 }catch{}
 return available.filter(f=>f.order!==undefined).sort((a,b)=>a.order!-b.order!).map(f=>f.id);
}

function button(text:string){
 const b=document.createElement('button');
 b.type='button';b.textContent=text;
 return b;
}

// Only membership and order persist here. A preview never writes viewer settings.
export function createFieldDirectory(home:HTMLElement,catalog:HTMLElement,tiles:Map<string,HTMLElement>,
 openDirectory:()=>void,report:(message:string)=>void,preview:Preview,decorate:(btn:HTMLButtonElement,label:string)=>void){
 let subscribed:string[]=[];
 const title=document.createElement('div');
 title.className='layer-group-head subscription-heading';
 const count=document.createElement('span');
 const sort=button('排序');
 sort.setAttribute('aria-pressed','false');
 title.append(count,sort);
 const matrix=document.createElement('div');
 matrix.className='map-layer-choices layer-icon-matrix';
 matrix.setAttribute('aria-label','订阅场');
 const empty=button('暂无订阅场 · 前往场目录');
 empty.className='subscription-empty';
 empty.onclick=openDirectory;
 const close=button('');
 close.className='preview-close';close.hidden=true;
 home.append(title,close,matrix,empty);

 const search=document.createElement('input');
 search.type='search';search.placeholder='搜索场名称或来源';
 search.setAttribute('aria-label','搜索场');
 const list=document.createElement('div');
 list.className='field-directory';
 const none=document.createElement('p');
 none.textContent='没有匹配的场';none.hidden=true;none.setAttribute('role','status');
 const tip=document.createElement('small');
 tip.textContent='订阅只添加快捷入口。临时预览一次显示一个场，不改变原有开关。';
 catalog.classList.add('catalog-page');
 catalog.append(search,list,none,tip);
 const fields=new Map<string,Entry>();
 const temporaryTiles=new Map<string,HTMLButtonElement>();
 let selected:Entry|undefined,pending=false,revision=0;
 function update(){
  close.hidden=!selected;
  close.textContent=selected?'关闭预览 · '+selected.label:'';
  if(lastSnapshot)for(const sync of syncRows)sync(lastSnapshot);
 }
 function failed(error:Error){
  revision++;selected=undefined;pending=false;
  void preview.reset().catch(()=>{});
  report(error.message);update();
 }
 function toggle(field?:Entry){
  const version=++revision;
  selected=field?.id===selected?.id?undefined:field;
  pending=!!selected;
  report('');update();
  void preview.show(selected,selected?.key?viewerLayers[selected.key]:undefined).then(()=>{
   if(version===revision){pending=false;update();}
  }).catch(error=>{if(version===revision)failed(error);});
 }
 close.onclick=()=>toggle();
 let lastSnapshot:ViewerSnapshot|undefined;
 let sorting=false;
 let last:ViewerSnapshot['fieldCatalog']|undefined;
 let syncRows:((s:ViewerSnapshot)=>void)[]=[];
 const filterGroups:((q:string)=>boolean)[]=[];
 function filter(){
  const q=search.value.trim().toLocaleLowerCase();
  none.hidden=filterGroups.map(fn=>fn(q)).some(Boolean);
 }
 search.oninput=filter;
 function save(){
  try{localStorage.setItem(storageKey,JSON.stringify(subscribed));}
  catch{report('订阅设置只能在当前页面保留');}
  showTiles();
 }
 function showTiles(){
  const entries=subscribed.map(id=>fields.get(id)).filter((field):field is Entry=>!!field);
  sort.hidden=entries.length<2;
  if(sort.hidden)sorting=false;
  sort.textContent=sorting?'完成':'排序';
  sort.setAttribute('aria-pressed',String(sorting));
  count.textContent='订阅场 · '+entries.length;
  matrix.hidden=!entries.length;
  empty.hidden=!!entries.length;
  matrix.replaceChildren();
  entries.forEach(({id,key,label},i)=>{
   const tile=key?tiles.get(key)!:temporaryTiles.get(id)!;
   if(!sorting){matrix.append(tile);return;}
   const item=document.createElement('div');
   item.className='field-order';item.dataset.field=id;
   const name=document.createElement('span');
   name.textContent=tile.querySelector('.icon-tile-label')!.textContent;
   item.append(name);
   for(const step of [-1,1]){
    const move=button(step<0?'←':'→');
    move.setAttribute('aria-label',(step<0?'前移':'后移')+label);
    const other=entries[i+step];
    move.disabled=!other;
    move.onclick=()=>{
     const a=subscribed.indexOf(id),b=subscribed.indexOf(other.id);
     [subscribed[a],subscribed[b]]=[subscribed[b],subscribed[a]];
     save();
     const moved=matrix.children[i+step];
     const next=moved.querySelectorAll('button')[step<0?0:1];
     (next.disabled?moved.querySelector('button:enabled') as HTMLButtonElement:next).focus();
    };
    item.append(move);
   }
   matrix.append(item);
  });
 }
 sort.onclick=()=>{sorting=!sorting;showTiles();};

 function addGroup(label:string,owner:string,entries:Entry[]){
  const section=document.createElement('details');
  section.open=true;
  const heading=document.createElement('summary');
  const table=document.createElement('table');
  table.setAttribute('aria-label',label);
  const columns=table.createTHead().insertRow();
  for(const text of ['订阅','场名称','来源','状态']){
   const th=document.createElement('th');
   th.scope='col';th.textContent=text;columns.append(th);
  }
  const body=table.createTBody();
  const rows=entries.map(field=>{
   const {id,key,inputs}=field;
   const row=body.insertRow();
   const name=document.createElement('label');
   name.textContent=field.label;
   const info=[field.summary,field.unit,field.time].filter(Boolean);
   const binding=row.insertCell();
   {
    const box=document.createElement('input');
    box.type='checkbox';box.checked=subscribed.includes(id);
    box.setAttribute('aria-label','订阅'+field.label);
    box.onchange=()=>{
     if(box.checked)subscribed.push(id);
     else subscribed.splice(subscribed.indexOf(id),1);
     save();
    };
    binding.append(box);
    box.id='subscribe-'+id;name.htmlFor=box.id;
   }
   const nameCell=row.insertCell();
   nameCell.append(name);
   const help=controls.find(c=>c.key===key)?.help;
   name.title=[...info,help].filter(Boolean).join(' · ');
   if(inputs){
    const dependencies=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent='依赖场';
    const names=inputs.map(input=>fields.get(input)?.label??input);
    dependencies.append(summary,names.join('、'));
    nameCell.append(dependencies);
   }
   row.insertCell().textContent=owner;
   const state=row.insertCell();
   const action=button('预览');
   action.className='field-preview';
   action.onclick=()=>toggle(field);
   state.append(action);
   const tile=temporaryTiles.get(id);
   syncRows.push(s=>{
    const active=selected?.id===id;
    const disabled=!s.gpu||!!key&&overlayDisabled(key,s);
    const visible=!!key&&s.settings[key];
    const status=active?(pending?'加载中':'关闭'):(disabled?'不可用':visible?'显示中':'预览');
    const stateKey=[active,disabled,visible,pending&&active].join('/');
    if(action.dataset.state===stateKey)return;
    action.dataset.state=stateKey;
    action.textContent=status;
    action.disabled=disabled&&!active;
    action.title=(active?'关闭预览':visible?'已显示，临时预览':'临时预览')+field.label;
    action.setAttribute('aria-label',(active?'关闭预览':'预览')+field.label);
    action.setAttribute('aria-pressed',String(active));
    state.className=disabled?'unavailable':visible||active?'visible-field':'';
    if(tile){tile.disabled=action.disabled;tile.setAttribute('aria-pressed',String(active));}
   });
   return {row,match:[label,owner,field.label,id,name.title].join(' ').toLocaleLowerCase()};
  });
  filterGroups.push(q=>{
   let n=0;
   for(const {row,match} of rows){
    row.hidden=!match.includes(q);
    if(!row.hidden)n++;
   }
   section.hidden=!n;
   if(q&&n)section.open=true;
   heading.textContent=label+' · '+n;
   return n>0;
  });
  section.append(heading,table);list.append(section);
 }
 function syncDirectory(s:ViewerSnapshot){
  lastSnapshot=s;
  const current=s.fieldCatalog;
  const directory=current?.fieldDirectory;
  if(!fields.size||directory!==last?.fieldDirectory){
   last=current;
   fields.clear();temporaryTiles.clear();
   const keys=Object.keys(viewerLayers) as FieldKey[];
   for(const group of directory??[])for(const f of group.fields){
    const key=keys.find(k=>viewerLayers[k]===f.layer&&tiles.has(k));
    const entry={...f,key};
    fields.set(f.id,entry);
    if(!key){
     const tile=button('');
     tile.className='choice';decorate(tile,f.label);
     tile.title='临时预览'+f.label;
     tile.onclick=()=>toggle(entry);
     temporaryTiles.set(f.id,tile);
    }
   }
   if(selected&&!fields.has(selected.id))toggle();
   subscribed=readSubscriptions([...fields.values()]);
   syncRows=[];filterGroups.length=0;
   list.replaceChildren();
   for(const group of directory??[])addGroup(group.label,group.owner,group.fields.map(f=>fields.get(f.id)!));
   filter();showTiles();
  }
  for(const sync of syncRows)sync(s);
 }
 return Object.assign(syncDirectory,{failed});
}
