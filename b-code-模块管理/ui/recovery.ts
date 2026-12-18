import {managementTool} from '../../b-code-共享组件/contracts/viewer-tools.js';
import {callTool} from '../../b-code-共享组件/contracts/tool-client.js';
import type {ExtensionContext} from '../../b-code-共享组件/viewer/extensions.js';
import type {ModuleState} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';

// Keep management reachable even when the panel or its entire group is off.
export function mount({components,signal,render}:ExtensionContext){
 if(render)return;
 const button=document.createElement('button');
 button.id='restoreControls';
 button.className='surface';
 button.textContent='恢复控制面板';
 button.style.cssText='position:fixed;right:16px;bottom:16px;z-index:100;padding:8px 12px;cursor:pointer';
 button.hidden=true;
 document.body.append(button);
 button.onclick=async()=>{
  button.disabled=true;
  try{
   const modules=await callTool<ModuleState[]>(managementTool,{action:'list'});
   const shared=modules.find(m=>m.id==='shared');
   if(!shared)throw Error('未安装共享组件');
   if(!shared.enabled)await callTool(managementTool,{action:'enable',id:shared.id});
   if(shared.components?.some(c=>c.id==='control-panel'&&!c.enabled))
    await callTool(managementTool,{action:'enable',id:shared.id,component:'control-panel'});
   button.textContent='恢复控制面板';
  }catch(error){button.textContent='重试恢复 · '+(error as Error).message;}
  finally{button.disabled=false;}
 };
 signal.addEventListener('abort',()=>button.remove(),{once:true});
 return {refresh(){button.hidden=components().includes('control-panel');}};
}
