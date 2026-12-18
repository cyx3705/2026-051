import {callTool} from '../contracts/tool-client.js';
import {checkCommand,viewerTool,commandOwner,featureTool} from '../contracts/viewer-tools.js';
import type {PanelCommand,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';

export function connectCommands(snapshot:()=>ViewerSnapshot,apply:(command:PanelCommand)=>Promise<void>,features:()=>string[]){
 const root='/modes/tools/api/';
 const stream=new EventSource(root+'connect');
 let viewer='',token='';
 stream.addEventListener('ready',event=>{
  ({viewer,token}=JSON.parse(event.data));
 });
 stream.onerror=()=>{viewer='';};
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
 return {
  async execute(command:PanelCommand){
   if(!viewer)throw Error('地图工具正在连接，请稍后重试');
   const owner=commandOwner(command);
   await callTool(owner?featureTool(owner):viewerTool,{action:'execute',viewer,command});
  },
  close(){stream.close();}
 };
}
