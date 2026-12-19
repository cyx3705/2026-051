import {PANEL_CHANNEL,PANEL_VERSION} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {allDirty, cameraDirty, settingsDirty, textDirty, modeDirty,type PanelPage,type ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {ExtensionContext} from './extensions.js';
import {isMapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';

export function mount({map,signal,render,snapshot,execute,action,settingsChanged}:ExtensionContext){
 if(render)return;
 const trigger=document.getElementById('openControl')!;
 trigger.hidden=false;
 const shell=document.getElementById('controlWindow')!,viewport=document.getElementById('viewport')!;
 let frame:HTMLIFrameElement|undefined,ready=false,page:PanelPage='home',placed=!!shell.style.left;
 let revision=0,dirty=allDirty;
 const post=(message:object)=>{if(ready)frame?.contentWindow?.postMessage(message,location.origin);};
 function publish(force=false){
  if(!ready||shell.hidden)return;
  const mask=force?allDirty:dirty;
  if(!mask)return;
  dirty=0;
  const value=snapshot();
  const patch:Partial<ViewerSnapshot>={};
  if(mask&cameraDirty)Object.assign(patch,{camera:value.camera,cameraInteracting:value.cameraInteracting});
  if(mask&settingsDirty)Object.assign(patch,{settings:value.settings,calendarDate:value.calendarDate,gpu:value.gpu,
    blend:value.blend,populationAvailable:value.populationAvailable,buildingAvailable:value.buildingAvailable,ethnicityAvailable:value.ethnicityAvailable,
    timelineLocked:value.timelineLocked,historicalRegions:value.historicalRegions,predictions:value.predictions,waterOverlayAvailable:value.waterOverlayAvailable});
  if(mask&textDirty)patch.text=value.text;
  if(mask&modeDirty)patch.pages=value.pages;
  post({channel:PANEL_CHANNEL,version:PANEL_VERSION,type:'state',revision:++revision,dirty:mask,snapshot:patch});
 }
 function open(target?:PanelPage){
  if(target)page=target;shell.hidden=false;
  if(!placed){shell.style.left=Math.max(12,(innerWidth-shell.offsetWidth)/2)+'px';shell.style.top=Math.max(12,(innerHeight-shell.offsetHeight)/2)+'px';placed=true;}
  if(!frame){frame=document.createElement('iframe');frame.title='Nomos 控制面板';frame.src=new URL('./control-panel.html',import.meta.url).href;document.getElementById('panelContent')!.append(frame);}
  else {post({channel:PANEL_CHANNEL,version:1,type:'page',page});publish(true);}shell.focus();
 }
 function hide(){shell.hidden=true;viewport.focus();}
 trigger.onclick=()=>shell.hidden?open():hide();
 window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!shell.hidden)hide();},{signal});
 window.addEventListener('message',async e=>{
  if(e.origin!==location.origin||e.source!==frame?.contentWindow)return;const m=e.data;
  if(m?.channel!==PANEL_CHANNEL||m.version!==PANEL_VERSION)return;
  if(m.type==='ready'){ready=true;post({channel:PANEL_CHANNEL,version:1,type:'page',page});publish(true);}
  else if(m.type==='snapshot')publish(true);
  else if(m.type==='tab')page=m.page;
  else if(m.type==='action')action(m.page,m.card,m.id);
  else if(m.type==='close')hide();
  else if(m.type==='command'&&Number.isSafeInteger(m.id)&&m.command){
   try{await execute(m.command);post({channel:PANEL_CHANNEL,version:1,type:'result',id:m.id,ok:true});}
   catch(error){post({channel:PANEL_CHANNEL,version:1,type:'result',id:m.id,ok:false,error:(error as Error).message});}
  }
 },{signal});
 let pending:ReturnType<typeof setTimeout>|undefined;
 function notify(mask=textDirty){
  dirty|=mask;
  if(!ready||shell.hidden||document.hidden||pending!==undefined)return;
  pending=setTimeout(()=>{pending=undefined;publish();},100);
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)settingsChanged();},{signal});
 window.addEventListener('pagehide',()=>clearTimeout(pending),{once:true,signal});
 let shownPitch=-1;
 function frameChanged(pitch:number){
  if(shownPitch!==pitch){shownPitch=pitch;notify(settingsDirty);}
  notify(cameraDirty);
 }

 const off=map.on('frame',()=>frameChanged(map.renderer.state.globePitch));
 const reopen=shell.dataset.page;
 if(reopen)open(reopen);
 function directoryChanged(panelsChanged:boolean){
  if(!frame)return;
  if(panelsChanged){
   ready=false;
   frame.src=frame.src;
  }else post({channel:PANEL_CHANNEL,version:PANEL_VERSION,type:'directory'});
 }
 function openInitialPanel(){
  const params=new URLSearchParams(location.search);
  if(params.has('panel'))open(params.get('panel')!);
  else if(isMapStyle(params.get('style')))open('style');
  else if(params.get('blend')==='1')open('blend');
 }
 signal.addEventListener('abort',()=>{
  off();clearTimeout(pending);
  if(shell.hidden)delete shell.dataset.page;
  else shell.dataset.page=page;
  shell.hidden=trigger.hidden=true;
  trigger.onclick=null;
  frame?.remove();
 },{once:true});
 return {openPanel:open,notify,directoryChanged,openInitialPanel};
}
