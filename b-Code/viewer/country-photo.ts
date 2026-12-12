import {countryPhotoEndpoint,countryPhotoFilename,countryPhotoSizes,defaultCountryPhotoSize,isCustomPhotoCountry,photoCountryName,photoOwnership,
 type CountryPhotoCountry,type CountryPhotoSnapshot,type PhotoArea,type PhotoAreaSelection,type PhotoCustomCountry,type PhotoEdit,type PhotoLevel,type PhotoPoint,type PhotoPolygons} from '../contracts/country-photo.js';
import {closedBoundaryEndpoint,encodeBoundarySelection} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/closed-boundary.js';
import {photoFilm,videoPath} from '../contracts/photo-video.js';

export function mountCountryPhoto(button:HTMLButtonElement,panel:HTMLElement,request:typeof fetch,
 prepareMap:(signal:AbortSignal,preferredDate?:string)=>Promise<CountryPhotoSnapshot>,redraw:()=>void,
 lineSource:()=>PhotoAreaSelection['linework']['source'],
 searchBorders:(point:PhotoPoint,level:PhotoLevel,radius:number,source:PhotoAreaSelection['linework']['source'],signal:AbortSignal)=>Promise<PhotoAreaSelection['linework']>,
 getDisplayQuality:()=>number){
 const form=panel.querySelector('form')!;
 const country=panel.querySelector<HTMLOutputElement>('[data-photo-country]')!;
 const mapDate=panel.querySelector<HTMLOutputElement>('[data-photo-date]')!;
 const size=panel.querySelector<HTMLSelectElement>('[data-photo-size]')!;
 const submit=panel.querySelector<HTMLButtonElement>('[type=submit]')!;
 const film=panel.querySelector<HTMLButtonElement>('[data-film-export]')!;
 const share=panel.querySelector<HTMLButtonElement>('[data-film-share]')!;
 const selection=panel.querySelector<HTMLInputElement>('[data-film-selection]')!;
 const cancelFilm=panel.querySelector<HTMLButtonElement>('[data-film-cancel]')!;
 const progress=panel.querySelector<HTMLProgressElement>('[data-film-progress]')!;
 const download=panel.querySelector<HTMLAnchorElement>('[data-film-download]')!;
 const hint=panel.querySelector<HTMLElement>('[data-film-hint]')!;
 const format=`德国样片 · ${photoFilm.duration} 秒 · ${photoFilm.width} × ${photoFilm.height} · ${photoFilm.fps} fps`;
 let filmRequest:AbortController|undefined;
 const undo=panel.querySelector<HTMLButtonElement>('[data-photo-undo]')!;
 const status=panel.querySelector<HTMLElement>('[data-photo-status]')!;
 const actions=[...panel.querySelectorAll<HTMLButtonElement>('[data-photo-merge]')];
 const newButton=panel.querySelector<HTMLButtonElement>('[data-photo-new]')!;
 const newCountry=panel.querySelector<HTMLElement>('[data-photo-new-country]')!;
 const nameInput=panel.querySelector<HTMLInputElement>('[data-photo-name]')!;
 const create=panel.querySelector<HTMLButtonElement>('[data-photo-create]')!;
 const draftList=panel.querySelector<HTMLElement>('[data-photo-draft-list]')!;
 const drafts=panel.querySelector<HTMLSelectElement>('[data-photo-drafts]')!;
 const help=panel.querySelector<HTMLElement>('[data-photo-help]')!;
 const normalHelp=help.textContent;
 const actionFor=(button:HTMLButtonElement)=>button.dataset.photoMerge==='islands'?'islands':Number(button.dataset.photoMerge) as 0|PhotoLevel;
 let action:0|PhotoLevel|'islands'|undefined;
 let lifetime:AbortController|undefined,areaRequest:AbortController|undefined;
 let date:string|undefined,modernCountries:CountryPhotoCountry[]|undefined;
 let byId=new Map<string,CountryPhotoCountry>();
 let selected:CountryPhotoCountry|undefined;
 let edits:PhotoEdit[]=[];
 let customCountries:PhotoCustomCountry[]=[];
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
  const eligible=!date&&selected?.iso==='DEU'&&!edits.length;
  film.disabled=!eligible||!ready||busy;
  share.disabled=submit.disabled||!!date;
  hint.textContent=eligible?format:date?'AI 视频请切回 2000 年基准地图。':'选好国家后交给 AI 编写并配乐。德国原版可直接导出。';
  if(!selected||selection.dataset.country!==selected.id||selection.dataset.count!==String(edits.length)||date)selection.hidden=true;
  cancelFilm.hidden=progress.hidden=!filmRequest;
  if(!eligible)download.hidden=true;
  size.disabled=busy;
  undo.disabled=!edits.length||busy;
  newButton.disabled=!ready||busy;
  draftList.hidden=!customCountries.length;
  drafts.disabled=busy;
  drafts.value=selected&&isCustomPhotoCountry(selected.id)?selected.id:'';
  help.textContent=action==='islands'?'左键选接收国家，按住右键拖框。松开并入完整框住的岛屿，Esc 取消。':normalHelp;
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
  customCountries=[];
  drafts.length=1;
  newCountry.hidden=true;
  newButton.setAttribute('aria-expanded','false');
  nameInput.value='';
 }
 function close(){
  if(!lifetime)return;
  lifetime.abort();
  filmRequest=undefined;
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
   drafts.add(new Option(name,id));
   newCountry.hidden=true;
   newButton.setAttribute('aria-expanded','false');
   nameInput.value='';
   status.textContent=`已选中 ${name}。选择并入方式后，右键地图添加领土。`;
   update();redraw();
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
  update();
  status.textContent='';
  redraw();
 }
 drafts.onchange=()=>selectCountry(drafts.value);

 async function post(path:string,data:unknown,signal:AbortSignal){
  const response=await request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
  if(path===videoPath&&response.status===404)throw Error('当前 Studio 服务尚未加载视频导出接口，请重启 Studio 后重试。');
  if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'拍照操作失败');
  return response;
 }

 async function loadSnapshot(snapshot:CountryPhotoSnapshot,signal:AbortSignal){
  try{
   date=snapshot.date;
   update();
   let countries=snapshot.countries;
   if(!countries){
    if(!modernCountries){
     const response=await request(countryPhotoEndpoint,{signal});
     if(!response.ok)throw Error('无法读取国家列表，请关闭面板后重试。');
     modernCountries=await response.json() as CountryPhotoCountry[];
    }
    countries=modernCountries;
   }
   signal.throwIfAborted();
   byId=new Map(countries.map(item=>[item.id,item]));
   status.textContent='';
   ready=true;update();
  }catch(error){
   if(!signal.aborted)status.textContent=(error as Error).message;
  }
 }

 function applyEdits(next:PhotoEdit[],message:string){
  if(!lifetime||busy)return;
  cancelArea();
  edits=next;
  status.textContent=message;
  update();
  redraw();
 }
 undo.onclick=()=>applyEdits(edits.slice(0,-1),'已撤销上一次归属调整。');

 const exportEdits=()=>edits.map(edit=>({...edit,destination:keyFor(byId.get(edit.destination)!),
  ...(edit.level===0?{source:keyFor(byId.get(edit.source)!)}:{})}));
 selection.onclick=()=>selection.select();
 share.onclick=async()=>{
  if(!selected||!lifetime||share.disabled)return;
  const signal=lifetime.signal;
  cancelArea();busy=true;update();
  try{
   const response=await post(videoPath+'/selection',{country:keyFor(selected),size:size.value,
    edits:exportEdits(),customCountries,displayQuality:getDisplayQuality()},signal);
   const data=await response.json();
   signal.throwIfAborted();
   selection.dataset.country=selected.id;selection.dataset.count=String(edits.length);
   selection.value=data.selection;selection.hidden=false;selection.select();
   status.textContent='已保存选区快照。复制编号给 AI，用 nomos_country_video 开始。';
  }catch(e){if(!signal.aborted)status.textContent=(e as Error).message;}
  finally{if(!signal.aborted){busy=false;update();}}
 };

 cancelFilm.onclick=()=>filmRequest?.abort();
 film.onclick=async()=>{
  if(film.disabled||!lifetime||!selected)return;
  cancelArea();
  const controller=filmRequest=new AbortController();
  const signal=AbortSignal.any([controller.signal,lifetime.signal]);
  progress.removeAttribute('value');
  download.hidden=true;busy=true;update();
  status.textContent='正在准备德国地图图层…';
  try{
   const response=await post(videoPath,{country:selected.iso,displayQuality:getDisplayQuality()},signal);
   const reader=response.body!.pipeThrough(new TextDecoderStream()).getReader();
   let pending='';
   for(;;){
    const {done,value}=await reader.read();
    signal.throwIfAborted();
    if(done)throw Error('导出连接中断');
    const lines=(pending+value).split('\n');pending=lines.pop()!;
    for(const line of lines){
     const row=JSON.parse(line);
     if(row.error)throw Error(row.error);
     if(row.output){
      download.href=response.url+'/'+encodeURIComponent(row.output);
      download.hidden=false;download.click();
      status.textContent='视频已生成，下载已开始。';
      return;
     }
     if(typeof row.progress==='number'){
      progress.value=row.progress;
      status.textContent='正在导出视频 '+Math.floor(row.progress*100)+'%';
     }
    }
   }
  }catch(error){
   if(filmRequest===controller)status.textContent=signal.aborted?'已取消视频导出。':(error as Error).message;
  }finally{
   if(filmRequest===controller){filmRequest=undefined;busy=false;update();}
  }
 };

 form.onsubmit=async event=>{
  event.preventDefault();
  const signal=lifetime?.signal;
  if(!signal||!selected||submit.disabled)return;
  cancelArea();
  const key=keyFor(selected);
  const exportDate=date;
  const [width,height]=countryPhotoSizes[size.value as keyof typeof countryPhotoSizes];
  busy=true;update();
  status.textContent=`正在渲染 ${width} × ${height}，请稍候…`;
  try{
   const response=await post(countryPhotoEndpoint,{country:key,size:size.value,edits:exportEdits(),date:exportDate,customCountries,
    displayQuality:getDisplayQuality()},signal);
   const png=await response.blob();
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
 };

 return {
  get active(){return lifetime!==undefined;},
  get date(){return date;},
  get selected(){return selected?.id;},
  get mergeLevel(){return action;},
  get edits(){return edits;},
  selectCountry,
  async pickIslands(select:(signal:AbortSignal)=>Promise<PhotoPolygons>){
   if(!ready||busy||action!=='islands')return;
   cancelArea();
   if(!selected){status.textContent='请先左键选定出图国家。';return;}
   const {id:destination,name}=selected;
   const controller=areaRequest=new AbortController();
   status.textContent='正在识别框内岛屿…';
   try{
    const geometry=await select(controller.signal);
    controller.signal.throwIfAborted();
    if(!geometry.length){status.textContent='未框住完整岛屿，请扩大选框。';return;}
    // A multipolygon is a single existing region edit, including for undo and PNG export.
    applyEdits([...edits,{level:2,geometry,destination}],`已将 ${geometry.length} 座岛屿并入 ${name}。`);
   }catch(error){
    if(!controller.signal.aborted)status.textContent=(error as Error).message;
   }finally{
    if(areaRequest===controller)areaRequest=undefined;
   }
  },
  cancelIslands(){
   if(action!=='islands')return;
   cancelArea();
   status.textContent='已取消框选。';
  },
  async pickArea(point:PhotoPoint,sourceId?:string){
   if(!ready||busy)return;
   cancelArea();
   const level=action;
   if(level==='islands')return;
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
     const response=await request(closedBoundaryEndpoint,{method:'POST',signal,
      headers:{'Content-Type':'application/octet-stream'},body:encodeBoundarySelection({linework,point,level,coast:true})});
     if(!response.ok){
      const payload=await response.json().catch(()=>undefined);
      throw Error(payload?.error??`闭合边线识别失败（HTTP ${response.status}）`);
     }
     const {areas,water}:{areas:PhotoArea[];water?:boolean}=await response.json();
     signal.throwIfAborted();
     if(water)throw Error('该点位于水面，请点击岸上的省县。');
     checkedLand=true;
     const hit=areas.find(area=>area.level===level);
     return hit&&{...hit,lineSource:linework.source};
    };
    let hit:Awaited<ReturnType<typeof identify>>;
    for(const radius of level===1?[260_000,720_000]:[85_000,250_000]){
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
   filmRequest=undefined;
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
