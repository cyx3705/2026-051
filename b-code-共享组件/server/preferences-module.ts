import type {HostTool,ViewerSettingsStore} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {mergeSettings,sanitizeSettings} from '../contracts/viewer-settings.js';
import {settingsTool} from '../contracts/viewer-tools.js';
export const activate=({settings}:{settings:ViewerSettingsStore})=>({
 settingsPolicy:{mergeSettings,sanitizeSettings},
 tools:[{
  definition:{name:settingsTool,description:'读取或保存地图偏好。defaults 只补缺失字段，update 合并修改，作用于后续打开的地图。',inputSchema:{
   type:'object',required:['action'],properties:{action:{enum:['read','defaults','update']},patch:{type:'object'}}}},
  async call({action,patch}){
   if(action!=='read'&&((action!=='defaults'&&action!=='update')||!patch||typeof patch!=='object'||Array.isArray(patch)))throw Error('需要有效的设置补丁');
   const result=action==='read'?await settings.read():await settings.update(patch as Record<string,unknown>,action==='defaults');
   return {content:[{type:'text',text:JSON.stringify(result)}]};
  }
 }] satisfies HostTool[]
});
