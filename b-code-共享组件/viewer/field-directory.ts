import {viewerLayers,overlayDisabled} from '../contracts/panel-overlays.js';
import {controls} from '../contracts/viewer-controls.js';
import type {ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';

type FieldKey=keyof typeof viewerLayers;
type Directory=NonNullable<NonNullable<ViewerSnapshot['fieldCatalog']>['fieldDirectory']>;
type Entry=Directory[number]['fields'][number]&{key?:FieldKey};
type Pinned=Entry&{key:FieldKey};
const storageKey='nomos.map.subscriptions.v1';
function readSubscriptions(entries:Entry[]):string[]{
 const available=entries.filter(f=>f.key);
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

// The directory owns only membership and order. The existing command bridge
// remains the sole writer of visibility, even for a field that is not pinned.
export function createFieldDirectory(home:HTMLElement,catalog:HTMLElement,tiles:Map<string,HTMLElement>,
 openDirectory:()=>void,report:(message:string)=>void){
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
 home.append(title,matrix,empty);

 const search=document.createElement('input');
 search.type='search';search.placeholder='搜索场名称或来源';
 search.setAttribute('aria-label','搜索场');
 const list=document.createElement('div');
 list.className='field-directory';
 const none=document.createElement('p');
 none.textContent='没有匹配的场';none.hidden=true;none.setAttribute('role','status');
 const tip=document.createElement('small');
 tip.textContent='订阅只调整首页快捷开关，保留地图显示状态。';
 catalog.classList.add('catalog-page');
 catalog.append(search,list,none,tip);
 const fields=new Map<string,Entry>();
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
  const entries=subscribed.map(id=>fields.get(id)).filter((field):field is Pinned=>!!field?.key);
  sort.hidden=entries.length<2;
  if(sort.hidden)sorting=false;
  sort.textContent=sorting?'完成':'排序';
  sort.setAttribute('aria-pressed',String(sorting));
  count.textContent='订阅场 · '+entries.length;
  matrix.hidden=!entries.length;
  empty.hidden=!!entries.length;
  matrix.replaceChildren();
  entries.forEach(({id,key,label},i)=>{
   const tile=tiles.get(key)!;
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
   if(key){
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
   }else binding.textContent='—';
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
   if(!key)state.textContent=field.layer?'无控件':'无独立开关';
   else syncRows.push(s=>{
    const disabled=overlayDisabled(key,s);
    const status=disabled?'不可用':s.settings[key]?'显示中':'可用';
    if(state.textContent!==status){
     state.textContent=status;
     state.className=disabled?'unavailable':s.settings[key]?'visible-field':'';
    }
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
 return (s:ViewerSnapshot)=>{
  const current=s.fieldCatalog;
  const directory=current?.fieldDirectory;
  if(!fields.size||directory!==last?.fieldDirectory){
   last=current;
   fields.clear();
   const keys=Object.keys(viewerLayers) as FieldKey[];
   for(const group of directory??[])for(const f of group.fields){
    const key=keys.find(k=>viewerLayers[k]===f.layer&&tiles.has(k));
    fields.set(f.id,{...f,key});
   }
   subscribed=readSubscriptions([...fields.values()]);
   syncRows=[];filterGroups.length=0;
   list.replaceChildren();
   for(const group of directory??[])addGroup(group.label,group.owner,group.fields.map(f=>fields.get(f.id)!));
   filter();showTiles();
  }
  for(const sync of syncRows)sync(s);
 };
}
