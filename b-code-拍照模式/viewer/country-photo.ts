import {callTool,invokeTool} from '../../b-code-共享组件/contracts/tool-client.js';
import {photoTools} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import {photoSelectionEndpoint,type SavedSelection,type SelectionInfo,countryPhotoFilename,countryPhotoSizes,defaultCountryPhotoSize,isCustomPhotoCountry,photoCountryName,photoOwnership,
 type CountryPhotoCountry,type CountryPhotoSnapshot,type PhotoArea,type PhotoAreaSelection,type PhotoCustomCountry,type PhotoEdit,type PhotoLevel,type PhotoPoint,type PhotoPolygons} from '../contracts/country-photo.js';
import {appendProvinceEdits,regionBox,type PhotoBox} from './photo-box.js';
import {closedBoundaryEndpoint,encodeBoundarySelection,type BoundarySelection} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/closed-boundary.js';

import {photoAppearance,type PhotoAppearance} from '../contracts/country-photo.js';
export function mountCountryPhoto(button:HTMLButtonElement,panel:HTMLElement,request:typeof fetch,beforeRender:()=>Promise<void>|void,
 prepareMap:(signal:AbortSignal,preferredDate?:string)=>Promise<CountryPhotoSnapshot>,redraw:()=>void,
 lineSource:()=>PhotoAreaSelection['linework']['source'],
 searchBorders:(point:PhotoPoint,level:PhotoLevel,radius:number,source:PhotoAreaSelection['linework']['source'],signal:AbortSignal)=>Promise<PhotoAreaSelection['linework']>,
 getDisplayQuality:()=>number,getAppearance:()=>PhotoAppearance,
 captureView:(signal:AbortSignal)=>Promise<{png:Blob;width:number;height:number}>){
 const form=panel.querySelector('form')!;
 const country=panel.querySelector<HTMLOutputElement>('[data-photo-country]')!;
 const mapDate=panel.querySelector<HTMLOutputElement>('[data-photo-date]')!;
 const size=panel.querySelector<HTMLSelectElement>('[data-photo-size]')!;
 const submit=panel.querySelector<HTMLButtonElement>('[type=submit]')!;
 const viewport=panel.querySelector<HTMLButtonElement>('[data-photo-viewport]')!;
 const highlight=panel.querySelector<HTMLInputElement>('[data-photo-highlight]')!;
 highlight.onchange=redraw;
 const share=panel.querySelector<HTMLButtonElement>('[data-film-share]')!;
 const selection=panel.querySelector<HTMLInputElement>('[data-film-selection]')!;
 const hint=panel.querySelector<HTMLElement>('[data-film-hint]')!;
 const undo=panel.querySelector<HTMLButtonElement>('[data-photo-undo]')!;
 const status=panel.querySelector<HTMLElement>('[data-photo-status]')!;
 const actions=[...panel.querySelectorAll<HTMLButtonElement>('[data-photo-merge]')];
 const newButton=panel.querySelector<HTMLButtonElement>('[data-photo-new]')!;
 const newCountry=panel.querySelector<HTMLElement>('[data-photo-new-country]')!;
 const nameInput=panel.querySelector<HTMLInputElement>('[data-photo-name]')!;
 const create=panel.querySelector<HTMLButtonElement>('[data-photo-create]')!;
 const draftList=panel.querySelector<HTMLElement>('[data-photo-draft-list]')!;
 const drafts=panel.querySelector<HTMLSelectElement>('[data-photo-drafts]')!;
 const saved=panel.querySelector<HTMLSelectElement>('[data-photo-saved]')!;
 const restore=panel.querySelector<HTMLButtonElement>('[data-photo-restore]')!;
 const saveCopy=panel.querySelector<HTMLButtonElement>('[data-photo-save]')!;
 const cacheStatus=panel.querySelector<HTMLElement>('[data-photo-cache]')!;
 const help=panel.querySelector<HTMLElement>('[data-photo-help]')!;
 const normalHelp=help.textContent;
 type Action=0|PhotoLevel|'islands'|'regions';
 const actionFor=({dataset:{photoMerge}}:HTMLButtonElement):Action=>
  photoMerge==='islands'||photoMerge==='regions'?photoMerge:Number(photoMerge) as 0|PhotoLevel;
 let action:Action|undefined;
 let lifetime:AbortController|undefined,areaRequest:AbortController|undefined;
 let date:string|undefined,modernCountries:CountryPhotoCountry[]|undefined;
 let byId=new Map<string,CountryPhotoCountry>();
 let selected:CountryPhotoCountry|undefined;
 let edits:PhotoEdit[]=[];
 let customCountries:PhotoCustomCountry[]=[];
 let customNames:Record<string,string>={};
 let ready=false,busy=false;

 for(const [id,[width,height]] of Object.entries(countryPhotoSizes)){
  size.add(new Option(`${width} × ${height}`,id));
 }
 size.value=defaultCountryPhotoSize;
 const keyFor=(country:CountryPhotoCountry)=>date||isCustomPhotoCountry(country.id)?country.id:country.iso!;
 const hasLand=(id:string)=>{
  const current=photoOwnership(edits);
  return [...byId.keys()].some(key=>!isCustomPhotoCountry(key)&&(current.countries.get(key)??key)===id)||
   current.regions.some(region=>region.destination===id);
 };
 function update(){
  country.textContent=selected?.name??'请左键点击地图';
  mapDate.textContent=date??'2000 年基准';
  submit.disabled=!ready||!selected||busy||!hasLand(selected.id);
  viewport.disabled=!ready||busy;
  saveCopy.disabled=!ready||busy||!selected;
  saved.disabled=!ready||busy;
  restore.disabled=!ready||busy||!saved.value;
  share.disabled=submit.disabled||!!date;
  hint.textContent=date?'AI 视频请切回 2000 年基准地图。':'选好国家后交给 AI 编写并配乐。';
  if(!selected||selection.dataset.country!==selected.id||selection.dataset.count!==String(edits.length)||date)selection.hidden=true;
  size.disabled=busy;
  highlight.disabled=busy;
  undo.disabled=!edits.length||busy;
  newButton.disabled=!ready||busy;
  draftList.hidden=!customCountries.length;
  drafts.disabled=busy;
  drafts.value=selected&&isCustomPhotoCountry(selected.id)?selected.id:'';
  help.textContent=action==='regions'?'左键选接收国家，按住右键拖框。松开并入完整框住的陆地区域，Esc 取消。':
   action==='islands'?'左键选接收国家，按住右键拖框。松开并入完整框住的岛屿，Esc 取消。':normalHelp;
  for(const button of actions){
   button.disabled=!ready||busy;
   button.setAttribute('aria-pressed',String(action===actionFor(button)));
  }
 }
 function cancelArea(){
  areaRequest?.abort();
  areaRequest=undefined;
 }
 function resetDrafts(){
  writer=newWriter();
  cacheStatus.textContent='';
  selection.hidden=true;
  delete selection.dataset.country;
  customCountries=[];
  customNames={};
  drafts.length=1;
  newCountry.hidden=true;
  newButton.setAttribute('aria-expanded','false');
  nameInput.value='';
 }
 function close(){
  if(!lifetime)return;
  lifetime.abort();
  lifetime=undefined;
  cancelArea();
  panel.hidden=true;
  button.setAttribute('aria-pressed','false');
  ready=busy=false;
  date=undefined;
  selected=undefined;
  edits=[];
  resetDrafts();
  action=undefined;
  redraw();
 }
 panel.querySelector<HTMLButtonElement>('[data-photo-close]')!.onclick=()=>{close();button.focus();};
 for(const merge of actions)merge.onclick=()=>{
  cancelArea();
  const next=actionFor(merge);
  action=action===next?undefined:next;
  status.textContent='';
  update();
  redraw();
 };
 newButton.onclick=()=>{
  cancelArea();
  newCountry.hidden=!newCountry.hidden;
  newButton.setAttribute('aria-expanded',String(!newCountry.hidden));
  if(!newCountry.hidden)nameInput.focus();
 };
 create.onclick=()=>{
  if(!ready||busy)return;
  try{
   const name=photoCountryName(nameInput.value),id='photo-'+crypto.randomUUID().replaceAll('-','');
   selected={id,name};
   byId.set(id,selected);
   customCountries.push({id,name});
   customNames={...customNames,[id]:name};
   drafts.add(new Option(name,id));
   newCountry.hidden=true;
   newButton.setAttribute('aria-expanded','false');
   nameInput.value='';
   status.textContent=`已选中 ${name}。选择并入方式后，右键地图添加领土。`;
   update();redraw();queueSave();
  }catch(error){status.textContent=(error as Error).message;}
 };
 nameInput.onkeydown=event=>{
  if(event.key==='Enter'){event.preventDefault();create.click();}
 };
 function selectCountry(id:string|undefined){
  if(!ready||busy||!id)return;
  const choice=byId.get(id);
  if(!choice)return;
  selected=choice;
  cancelArea();
  queueSave();
  update();
  status.textContent='';
  redraw();
 }
 drafts.onchange=()=>selectCountry(drafts.value);

 async function loadSnapshot(snapshot:CountryPhotoSnapshot,signal:AbortSignal){
  try{
   date=snapshot.date;
   showSaved([]);
   update();
   let countries=snapshot.countries;
   if(!countries){
    if(!modernCountries){
     modernCountries=await callTool<CountryPhotoCountry[]>(photoTools.countries,{},signal);
    }
    countries=modernCountries;
   }
   signal.throwIfAborted();
   byId=new Map(countries.map(item=>[item.id,item]));
   status.textContent='';
   ready=true;update();void refreshSaved(signal);
  }catch(error){
   if(!signal.aborted)status.textContent=(error as Error).message;
  }
 }

 function applyEdits(next:PhotoEdit[],message:string){
  if(!lifetime||busy)return;
  cancelArea();
  edits=next;
  queueSave();
  status.textContent=message;
  update();
  redraw();
 }
 undo.onclick=()=>applyEdits(edits.slice(0,-1),'已撤销上一次归属调整。');

 const exportEdits=(items=edits,key=(id:string)=>keyFor(byId.get(id)!))=>items.map(edit=>({...edit,destination:key(edit.destination),
  ...(edit.level===0?{source:key(edit.source)}:{})}));
 async function cacheRequest<T>(suffix:string,init?:RequestInit):Promise<T>{
  const response=await request(photoSelectionEndpoint+suffix,init);
  if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'无法访问选区缓存');
  return response.json();
 }
 let visibleSelections:SelectionInfo[]=[];
 function showSaved(items:SelectionInfo[],current?:string){
  const list=visibleSelections=items.filter(item=>item.date===date);
  saved.replaceChildren();
  if(!list.length)saved.add(new Option('当前日期暂无缓存',''));
  for(const item of list){
   const time=new Date(item.updated).toLocaleString('zh-CN',{hour12:false});
   saved.add(new Option(item.name+' · '+(item.draft?'自动':'副本')+' · '+item.count+' 次 · '+time,item.selection));
  }
  if(current&&list.some(i=>i.selection===current))saved.value=current;
  restore.disabled=!ready||busy||!saved.value;
 }
 let listVersion=0;
 async function refreshSaved(signal:AbortSignal,current?:string){
  const token=++listVersion;
  try{
   const list=await cacheRequest<SelectionInfo[]>('',{signal});
   if(!signal.aborted&&token===listVersion){
    const known=new Map(list.map(s=>[s.selection,s]));
    for(const s of visibleSelections)if(s.updated>(known.get(s.selection)?.updated??0))known.set(s.selection,s);
    showSaved([...known.values()].sort((a,b)=>b.updated-a.updated),current||saved.value);
   }
  }catch(e){if(!signal.aborted&&token===listVersion)cacheStatus.textContent=(e as Error).message;}
 }
 function newWriter(){
  return {tail:Promise.resolve(),last:[] as PhotoEdit[],info:undefined as SelectionInfo|undefined,serial:0,fork:false};
 }
 let writer=newWriter();
 function queueSave(copy=false){
  if(!selected||!lifetime)return;
  const w=writer,serial=++w.serial,signal=lifetime.signal;
  const items=edits,ids=byId,day=date,key=(id:string)=>day||isCustomPhotoCountry(id)?id:ids.get(id)!.iso!;
  const input={country:key(selected.id),size:size.value,customCountries:customCountries.slice(),date:day,displayQuality:getDisplayQuality()};
  cacheStatus.textContent='正在保存到 F 盘…';
  // Serialize only the changed tail. Pending writes survive closing the panel.
  w.tail=w.tail.then(async()=>{
   let keep=0;
   while(keep<items.length&&keep<w.last.length&&items[keep]===w.last[keep])keep++;
   const changes=exportEdits(items.slice(keep),key);
   const result=await cacheRequest<SelectionInfo>('?draft',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({input:{...input,edits:changes},update:{id:w.info?.selection,updated:w.info?.updated,keep,fork:w.fork,copy}})});
   if(!copy){w.info=result;w.last=items;w.fork=false;}
   if(writer===w&&serial===w.serial&&!signal.aborted){
    cacheStatus.textContent=copy?'已保存独立副本到 F 盘。':'已自动保存到 F 盘。';
    showSaved([result,...visibleSelections.filter(s=>s.selection!==result.selection)],result.selection);
   }
  }).catch(error=>{
   if(!copy){w.info=undefined;w.last=[];}
   if(writer===w&&!signal.aborted)cacheStatus.textContent='选区保存失败，当前编辑仍保留。'+error.message;
  });
 }
 saveCopy.onclick=()=>queueSave(true);
 saved.onchange=()=>update();
 restore.onclick=async()=>{
  if(!ready||busy||!lifetime||!saved.value)return;
  const id=saved.value,signal=lifetime.signal;
  cancelArea();busy=true;update();
  try{
   await writer.tail;
   const record=await cacheRequest<SavedSelection>('?id='+encodeURIComponent(id),{signal});
   signal.throwIfAborted();
   if(record.date!==date)throw Error('请切回保存选区时的地图日期');
   const entries=[...byId.values()].filter(c=>!isCustomPhotoCountry(c.id));
   const next=new Map(entries.map(c=>[c.id,c]));
   for(const c of record.customCountries)next.set(c.id,c);
   const keys=new Map([...next.values()].map(c=>[keyFor(c),c.id]));
   const resolve=(key:string)=>{
    const value=keys.get(key);
    if(!value)throw Error('当前地图缺少选区国家 '+key);
    return value;
   };
   const owner=resolve(record.country);
   const restored=record.edits.map(edit=>edit.level===0?
    {...edit,source:resolve(edit.source),destination:resolve(edit.destination)}:
    {...edit,destination:resolve(edit.destination)});
   resetDrafts();
   byId=next;
   for(const c of record.customCountries){
    customCountries.push(c);customNames[c.id]=c.name;drafts.add(new Option(c.name,c.id));
   }
   edits=restored;selected=byId.get(owner);size.value=record.size;
   const prior=visibleSelections.find(item=>item.selection===id);
   if(prior){writer.info=prior;writer.last=edits;writer.fork=true;}
   saved.value=id;
   status.textContent='已读取 '+edits.length+' 次改归。继续编辑将另存为新选区。';
   redraw();
  }catch(e){if(!signal.aborted)status.textContent=(e as Error).message;}
  finally{if(!signal.aborted){busy=false;update();}}
 };
 selection.onclick=()=>selection.select();
 share.onclick=async()=>{
  if(!selected||!lifetime||share.disabled)return;
  const signal=lifetime.signal;
  cancelArea();busy=true;update();
  try{
   const data=await callTool<{selection:string}>(photoTools.selection,{country:keyFor(selected),size:size.value,
    edits:exportEdits(),customCountries,displayQuality:getDisplayQuality()},signal);
   signal.throwIfAborted();
   selection.dataset.country=selected.id;selection.dataset.count=String(edits.length);
   selection.value=data.selection;selection.hidden=false;selection.select();
   void refreshSaved(signal,data.selection);
   status.textContent='已保存选区快照。复制编号给 AI，用 nomos_country_video 开始。';
  }catch(e){if(!signal.aborted)status.textContent=(e as Error).message;}
  finally{if(!signal.aborted){busy=false;update();}}
 };

 async function download(currentView:boolean){
  const signal=lifetime?.signal;
  if(!signal||(currentView?viewport.disabled:submit.disabled))return;
  cancelArea();
  const key=currentView?'view':keyFor(selected!);
  const exportDate=date;
  let [width,height]:[number,number]=[...countryPhotoSizes[size.value as keyof typeof countryPhotoSizes]];
  busy=true;update();
  status.textContent=currentView?'正在渲染当前视野…':`正在渲染 ${width} × ${height}，请稍候…`;
  try{
   let png:Blob;
   if(currentView)({png,width,height}=await captureView(signal));
   else{
    const options={country:key,edits:exportEdits(),customCountries,displayQuality:getDisplayQuality(),
     appearance:{...photoAppearance(getAppearance()),highlight:highlight.checked}};
    await beforeRender();
    const result=await invokeTool(photoTools.render,{...options,size:size.value,date:exportDate},signal);
    const image=result.content?.find(block=>block.type==='image'&&block.mimeType==='image/png');
    if(!image)throw Error('未收到 PNG 图片');
    png=new Blob([Uint8Array.from(atob(image.data),ch=>ch.charCodeAt(0))],{type:image.mimeType});
   }
   signal.throwIfAborted();
   if(png.type!=='image/png')throw Error('宿主返回的图片格式无效。');
   const url=URL.createObjectURL(png);
   const link=document.createElement('a');
   link.href=url;
   link.download=countryPhotoFilename(key,width,height,exportDate);
   link.click();
   setTimeout(()=>URL.revokeObjectURL(url),30_000);
   status.textContent='PNG 已生成，下载已开始。';
  }catch(error){
   if(!signal.aborted)status.textContent=(error as Error).message;
  }finally{
   if(!signal.aborted){busy=false;update();}
  }
 }
 form.onsubmit=event=>{event.preventDefault();void download(false);};
 viewport.onclick=()=>download(true);

 async function closedAreas(input:BoundarySelection,signal:AbortSignal){
  const response=await request(closedBoundaryEndpoint,{method:'POST',signal,
   headers:{'Content-Type':'application/octet-stream'},body:encodeBoundarySelection(input)});
  if(!response.ok){
   const payload=await response.json().catch(()=>undefined);
   throw Error(payload?.error??'闭合边线识别失败（HTTP '+response.status+'）');
  }
  const {areas,water}:{areas:PhotoArea[];water?:boolean}=await response.json();
  signal.throwIfAborted();
  if(water)throw Error('该点位于水面，请点击岸上的省县。');
  return areas.find(area=>area.level===input.level);
 }

 return {
  get active(){return lifetime!==undefined;},
  get date(){return date;},
  get selected(){return selected?.id;},
  get highlight(){return highlight.checked;},
  get mergeLevel(){return action;},
  get edits(){return edits;},
  get customNames(){return customNames;},
  selectCountry,
  get boxPending(){return (action==='islands'||action==='regions')&&!!areaRequest;},
  async pickBox(box:PhotoBox,selectIslands:(signal:AbortSignal)=>Promise<PhotoPolygons>){
   if(!ready||busy||(action!=='islands'&&action!=='regions'))return;
   cancelArea();
   if(!selected){status.textContent='请先左键选定出图国家。';return;}
   const {id:destination,name}=selected;
   const land=action==='regions';
   const controller=areaRequest=new AbortController();
   status.textContent=land?'正在识别框内陆地边界…':'正在识别框内岛屿…';
   try{
    let geometry:PhotoPolygons;
    let source:PhotoAreaSelection['linework']['source'];
    if(land){
     const {point,bounds,radius,enclosed}=regionBox(box);
     const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
     const linework=await searchBorders(point,2,radius,lineSource(),signal);
     if(date)appendProvinceEdits(linework.reference,edits,bounds);
     source=linework.source;
     const hit=await closedAreas({linework,point,bounds,level:2,coast:true},signal);
     geometry=hit?.geometry.filter(enclosed)??[];
    }else geometry=await selectIslands(controller.signal);
    controller.signal.throwIfAborted();
    if(!geometry.length){
     status.textContent=land?'框内没有完整闭合的陆地区域，请把边界全部框入。':'未框住完整岛屿，请扩大选框。';
     return;
    }
    const unit=land?' 个陆地区域':' 座岛屿';
    applyEdits([...edits,{level:2,geometry,destination,lineSource:source}],'已将 '+geometry.length+unit+'并入 '+name+'。');
   }catch(error){
    if(!controller.signal.aborted)status.textContent=(error as Error).name==='TimeoutError'?'选区识别超时，请缩小选框重试。':(error as Error).message;
   }finally{
    if(areaRequest===controller)areaRequest=undefined;
   }
  },
  cancelBox(){
   if(action!=='islands'&&action!=='regions')return;
   cancelArea();
   status.textContent='已取消框选。';
  },
  async pickArea(point:PhotoPoint,sourceId?:string){
   if(!ready||busy)return;
   const level=action;
   // Some browsers dispatch contextmenu after pointerup. Do not abort a box just submitted.
   if(level==='islands'||level==='regions')return;
   cancelArea();
   if(level===undefined){status.textContent='请先选择并入方式。';return;}
   if(!selected){status.textContent='请先左键选定出图国家。';return;}
   const {id:destination,name}=selected;
   if(level===0){
    if(!sourceId||!byId.has(sourceId)){status.textContent='请右键点击要并入的国家。';return;}
    if(sourceId===destination){status.textContent='已是当前出图国家。';return;}
    applyEdits([...edits,{level:0,source:sourceId,destination}],`已将 ${byId.get(sourceId)!.name} 并入 ${name}。`);
    return;
   }
   const controller=areaRequest=new AbortController();
   const deadline=AbortSignal.timeout(8000);
   const signal=AbortSignal.any([controller.signal,deadline]);
   const timeoutMessage='选区识别超时，请重新点选。';
   const onTimeout=()=>{if(areaRequest===controller)status.textContent=timeoutMessage;};
   deadline.addEventListener('abort',onTimeout,{once:true,signal:controller.signal});
   status.textContent='正在识别闭合边线…';
   try{
    const source=lineSource();
    let checkedLand=false;
    const identify=async(linework:PhotoAreaSelection['linework'])=>{
     if(checkedLand&&(level===1?!linework.province.length:!linework.county.length&&!linework.datedCounty?.length))return;
     const hit=await closedAreas({linework,point,level,coast:true},signal);
     checkedLand=true;
     return hit&&{...hit,lineSource:linework.source};
    };
    let hit:Awaited<ReturnType<typeof identify>>;
    // Start with a local window for small provinces. The native picker
    // requires the complete face and rejects rings outside the window.
    for(const radius of level===1?[80_000,260_000,720_000]:[85_000,250_000]){
     if(hit)break;
     hit=await identify(await searchBorders(point,level,radius,source,signal));
    }
    if(!hit){status.textContent=`该${level===1?'省':'县'}在可用线图中没有闭合边界。`;return;}
    applyEdits([...edits,{...hit,level,destination}],`已将该${level===1?'省':'县'}并入 ${name}。`);
   }catch(error){
    if(!controller.signal.aborted)status.textContent=signal.aborted?timeoutMessage:(error as Error).message;
   }finally{
    deadline.removeEventListener('abort',onTimeout);
    if(areaRequest===controller)areaRequest=undefined;
   }
  },
  updateSnapshot(snapshot:CountryPhotoSnapshot){
   if(!lifetime||snapshot.date===date)return;
   lifetime.abort();
   const {signal}=lifetime=new AbortController();
   cancelArea();
   ready=busy=false;
   selected=undefined;
   edits=[];
   resetDrafts();
   redraw();
   status.textContent='正在载入国家边界…';
   void loadSnapshot(snapshot,signal);
  },
  async open(preferredDate?:string){
   if(lifetime)return;
   const {signal}=lifetime=new AbortController();
   panel.hidden=false;
   button.setAttribute('aria-pressed','true');
   update();
   status.textContent='正在载入国家边界…';
   try{
    const snapshot=await prepareMap(signal,preferredDate);
    signal.throwIfAborted();
    await loadSnapshot(snapshot,signal);
    if(!signal.aborted)redraw();
   }catch(error){
    if(!signal.aborted)status.textContent=(error as Error).message;
   }
  },
  close,
 };
}
