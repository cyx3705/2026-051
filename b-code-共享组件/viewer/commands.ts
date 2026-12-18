import type {ExtensionContext} from './extensions.js';
import {overlayFields} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {MapLayerFlags} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';

import {callTool} from '../contracts/tool-client.js';
import {controls} from '../contracts/viewer-controls.js';
import {checkCommand,viewerTool,commandOwner,featureTool} from '../contracts/viewer-tools.js';
import type {PanelCommand,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';

const sliders=new Set(controls.filter(c=>c.kind==='range'&&!c.commitOnChange).map(c=>c.key));
function sliderKey(command:PanelCommand){
 if(command.kind==='setting'&&sliders.has(command.key))return command.key;
 if(command.kind==='blend'){
  const fields=Object.keys(command.value);
  if(fields.length===1)return 'blend:'+fields[0]+':'+(command.enable??'');
 }
}

export function connectCommands(snapshot:()=>ViewerSnapshot,apply:(command:PanelCommand)=>Promise<void>,features:()=>string[]){
 const root='/modes/tools/api/';
 const stream=new EventSource(root+'connect');
 let viewer='',token='';
 let queued:{key:string;command:PanelCommand}|undefined;
 stream.addEventListener('ready',event=>{
  ({viewer,token}=JSON.parse(event.data));
 });
 stream.onerror=()=>{viewer='';queued=undefined;};
 stream.onmessage=async event=>{
  const {request,command}=JSON.parse(event.data);
  const headers={'Content-Type':'application/json','X-Nomos-Window':token};
  let body;
  try{
   if(command!==null)await apply(checkCommand(command));
   const {settings,camera,blend,calendarDate,timelineLocked,predictions,text}=snapshot();
   body=JSON.stringify({value:{viewer,settings,camera,blend,calendarDate,timelineLocked,predictions,text,components:features()}});
  }catch(error){body=JSON.stringify({error:(error as Error).message});}
  await fetch(root+'receipt?request='+request,{method:'POST',headers,body}).catch(()=>{});
 };
 // A browser tool call waits for a POST from this same origin. If every
 // connection is waiting for a receipt, none is available to deliver it.
 const lifetime=new AbortController();
 let tail=Promise.resolve();
 async function send(target:string,command:PanelCommand){
  if(!target||target!==viewer)throw Error('地图工具已断开，请重试');
  const owner=commandOwner(command);
  await callTool(owner?featureTool(owner):viewerTool,{action:'execute',viewer:target,command},lifetime.signal);
 }
 return {
  execute(command:PanelCommand){
   if(!viewer)return Promise.reject(Error('地图工具正在连接，请稍后重试'));
   const target=viewer;
   // A seek has its own cancellation path and can interrupt a previous seek.
   if(command.kind==='setting'&&(command.key==='regionYear'||command.key==='regionTimeline')){
    queued=undefined;
    return send(target,command);
   }
   const key=sliderKey(command);
   if(key&&queued?.key===key){
    queued.command=command;
    return tail;
   }
   const item={key,command};
   queued=key?item:undefined;
   const dispatch=()=>{
    if(queued===item)queued=undefined;
    return send(target,item.command);
   };
   // Keep actions and different controls in order even after a failed call.
   tail=tail.then(dispatch,dispatch);
   return tail;
  },
  close(){viewer='';queued=undefined;lifetime.abort();stream.close();}
 };
}

export function mount({map,render,signal,snapshot,components,settingsChanged,save}:ExtensionContext){
 if(render)return;
 const params=new URLSearchParams(location.search);
 const layerKeys:Record<string,keyof MapLayerFlags>={
  ...overlayFields,terrainPrediction:'terrainPrediction',
 };

 let timelineRequest:AbortController|undefined;
 async function apply(command:PanelCommand){
  if(command.kind==='action')map.action(command.name);
  else if(command.kind==='setting'&&['mapStyle','polityLanguage','paperLightness','saturation','contrast','projection','globeLighting','sunLon'].includes(command.key)){
   map.setView({[command.key]:command.value});
   if(location.search&&params.has('style')){
    const url=new URL(location.href);
    url.searchParams.delete('style');
    url.searchParams.delete('polityLanguage');
    url.searchParams.delete('paper');
    url.searchParams.delete('saturation');
    url.searchParams.delete('contrast');
    url.searchParams.delete('sun');
    params.delete('style');
    history.replaceState(history.state,'',url);
   }
  }
  else if(command.kind==='blend'){
   map.setView({blend:command.value,layers:command.enable?{[command.enable]:true}:undefined});
  }
  else if(command.key==='regionYear'||command.key==='regionTimeline'){
   if(snapshot().timelineLocked)throw Error('当前模式已锁定时间轴');
   const year=command.key==='regionYear'?Number(command.value):command.value?0:2000;
   const month=Math.round(year*12);
   const date=String(Math.floor(month/12)).padStart(4,'0')+'-'+String(month%12+1).padStart(2,'0')+'-01';
   timelineRequest?.abort();
   const request=timelineRequest=new AbortController();
   try{await map.seekHistoryDate(month>=24000?null:date,request.signal);}
   finally{if(timelineRequest===request)timelineRequest=undefined;}
  }else{
   const key=layerKeys[command.key];
   map.setView(key?{layers:{[key]:command.value}}:{[command.key]:command.value});
  }
  settingsChanged();save();
 }

 const bridge=connectCommands(snapshot,apply,components);
 const cancelPending=()=>timelineRequest?.abort();
 signal.addEventListener('abort',()=>{cancelPending();bridge.close();},{once:true});
 return {execute:bridge.execute,cancelPending};
}
