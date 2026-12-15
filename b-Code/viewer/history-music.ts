type Track={relPath:string;file:string;titleZh?:string;countryZh?:string;countryEn?:string;iso3?:string;durationSec?:number};
type Clip={clipId:string;info:Track;total:number;startSec:number};

async function music<T>(args:object,signal:AbortSignal){
 const response=await fetch('/mcp',{method:'POST',signal,headers:{'Content-Type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'nomos_music',arguments:args}})});
 if(!response.ok)throw Error('无法连接共享曲库');
 const {result,error}=await response.json();
 if(error||result?.isError)throw Error(error?.message||result.content[0].text);
 return {info:JSON.parse(result.content[0].text) as T,audio:result.content[1]?.data as string|undefined};
}

export function mountHistoryMusic(panel:HTMLElement,signal:AbortSignal,pauseTimeline:()=>void){
 const box=panel.querySelector<HTMLDetailsElement>('[data-history-music]')!;
 const search=box.querySelector<HTMLInputElement>('[type=search]')!;
 const list=box.querySelector('select')!,start=box.querySelector<HTMLInputElement>('[type=number]')!;
 const listen=box.querySelector<HTMLButtonElement>('[data-listen]')!,apply=box.querySelector<HTMLButtonElement>('[data-apply]')!;
 const sample=box.querySelector('audio')!,status=box.querySelector('p')!;
 const row=panel.querySelector<HTMLElement>('[data-history-track]')!;
 const soundtrack=new Audio();
 soundtrack.loop=true;
 let source:AbortController|undefined,playFrom:number|undefined;
 const tracks:Track[]=[];
 let loading=false,request:AbortController|undefined,preview:Clip|undefined,selected:Clip|undefined;
 const label=(track:Track)=>track.file.replace(/\.[^.]+$/,'');
 function clearPreview(){
  request?.abort();
  preview=undefined;apply.disabled=true;sample.hidden=true;
  sample.pause();sample.removeAttribute('src');sample.load();
  listen.disabled=!list.value;
  const track=tracks.find(t=>t.relPath===list.value);
  status.textContent=track?track.relPath+(track.durationSec?' · '+Math.round(track.durationSec)+' 秒':''):'没有匹配的曲目';
 }
 function filter(){
  const q=search.value.trim().toLowerCase();
  const matches=tracks.filter(t=>[t.relPath,t.titleZh,t.iso3,t.countryZh,t.countryEn].some(v=>v?.toLowerCase().includes(q)));
  list.replaceChildren(...matches.map(t=>new Option(label(t),t.relPath)));
  if(matches.length)list.selectedIndex=0;
  clearPreview();
 }
 async function load(){
  if(loading||tracks.length)return;
  loading=true;status.textContent='正在读取共享曲库…';
  try{
   let offset=0;
   for(;;){
    const {info}=await music<{tracks:Track[];next?:number}>({action:'list',offset},signal);
    tracks.push(...info.tracks);
    if(info.next===undefined)break;
    offset=info.next;
   }
   filter();
   if(!tracks.length)status.textContent='共享曲库为空，请检查 NomosData 的 BGM 目录。';
  }catch(e){tracks.length=0;if(!signal.aborted)status.textContent=(e as Error).message;}
  finally{loading=false;}
 }
 async function audition(){
  if(!list.value||!start.reportValidity())return;
  pauseTimeline();clearPreview();
  request=new AbortController();
  const active=AbortSignal.any([signal,request.signal]);
  listen.disabled=true;status.textContent='正在准备试听…';
  try{
   const {info,audio}=await music<Clip>({action:'listen',track:list.value,startSec:start.valueAsNumber,durationSec:30},active);
   if(active.aborted||!box.open)return;
   if(!audio)throw Error('未收到试听音频');
   sample.src='data:audio/mpeg;base64,'+audio;
   sample.hidden=false;
   preview=info;apply.disabled=false;
   status.textContent='全曲 '+Math.round(info.total)+' 秒，导出时从 '+info.startSec+' 秒开始，曲长不足会循环。';
   await sample.play();
  }catch(e){if(!active.aborted)status.textContent=(e as Error).message;}
  finally{if(!active.aborted)listen.disabled=false;}
 }
 function release(){
  source?.abort();playFrom=undefined;
  soundtrack.pause();
  if(soundtrack.src)URL.revokeObjectURL(soundtrack.src);
  soundtrack.removeAttribute('src');soundtrack.load();
 }
 function remove(){
  release();
  selected=undefined;row.hidden=true;apply.textContent='添加配乐';
 }
 function playbackError(){
  if(selected&&!signal.aborted){box.open=true;status.textContent='无法播放配乐，请重新试听并添加。';}
 }
 function sync(){
  if(playFrom===undefined||soundtrack.readyState<1)return;
  soundtrack.currentTime=playFrom;
  void soundtrack.play().catch(e=>{if(e.name!=='AbortError')playbackError();});
 }
 // The host streams whole files without byte ranges. A blob makes seeking
 // and looping work in Chromium even when the HTTP response is not seekable.
 async function prepare(clip:Clip,active:AbortSignal){
  try{
   const r=await fetch('/host/music/'+encodeURIComponent(clip.clipId),{signal:active});
   if(!r.ok)throw Error();
   const blob=await r.blob();
   if(!active.aborted)soundtrack.src=URL.createObjectURL(blob);
  }catch{if(!active.aborted)playbackError();}
 }
 soundtrack.addEventListener('loadedmetadata',sync,{signal});
 box.addEventListener('toggle',()=>{if(box.open)void load();else sample.pause();},{signal});
 search.addEventListener('input',filter,{signal});
 list.addEventListener('change',clearPreview,{signal});
 start.addEventListener('input',clearPreview,{signal});
 listen.addEventListener('click',audition,{signal});
 sample.addEventListener('play',pauseTimeline,{signal});
 apply.addEventListener('click',()=>{
  if(!preview)return;
  pauseTimeline();sample.pause();release();selected=preview;
  source=new AbortController();
  void prepare(selected,source.signal);
  row.querySelector('span')!.textContent=label(selected.info)+' · 从 '+selected.startSec+' 秒开始';
  row.hidden=false;apply.textContent='替换配乐';box.open=false;
 },{signal});
 row.querySelector('button')!.addEventListener('click',remove,{signal});
 signal.addEventListener('abort',()=>{clearPreview();remove();},{once:true});
 search.value='';list.replaceChildren();start.value='0';status.textContent='';
 if(box.open)void load();
 return {
  clipId:()=>selected?.clipId,
  pause(){playFrom=undefined;soundtrack.pause();},
  play(time:number){
   sample.pause();
   if(!selected)return;
   playFrom=(selected.startSec+time)%selected.total;
   sync();
  },
 };
}
