import {features} from './features.js';
import {VIEWER_ACTIONS,type PanelCommand} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {blendLimits} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';
import {isMapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';
import {controls} from './viewer-controls.js';

export const viewerTool='nomos_viewer',managementTool='nomos_modules',settingsTool='nomos_viewer_settings';
const keys=[...controls.map(c=>c.key),'regionTimeline','terrainPrediction','mapStyle'];
export const commandSchema={type:'object',required:['kind'],properties:{
 kind:{enum:['setting','blend','action']},key:{enum:keys},name:{enum:VIEWER_ACTIONS},
 value:{description:'setting 使用控件对应的布尔、数值或选项。blend 使用字段到系数的映射。'},enable:{enum:Object.keys(blendLimits)}
}};
export function checkCommand(input:unknown):PanelCommand{
 const cmd=input as PanelCommand;
 if(cmd?.kind==='action'&&VIEWER_ACTIONS.includes(cmd.name))return cmd;
 if(cmd?.kind==='blend'&&cmd.value&&typeof cmd.value==='object'&&!Array.isArray(cmd.value)&&
    (cmd.enable===undefined||Object.hasOwn(blendLimits,cmd.enable))&&Object.entries(cmd.value).every(([k,v])=>
     Object.hasOwn(blendLimits,k)&&typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=blendLimits[k as keyof typeof blendLimits]))return cmd;
 if(cmd?.kind==='setting'){
  const {key,value}=cmd;
  const control=controls.find(item=>item.key===key);
  if(key==='mapStyle'&&isMapStyle(value)||key==='terrainPrediction'&&(value===false||typeof value==='string')||
     (key==='regionTimeline'||control?.kind==='check')&&typeof value==='boolean'||
     control?.options?.some(([option])=>option===value)||
     control?.kind==='range'&&typeof value==='number'&&Number.isFinite(value)&&value>=control.min!&&value<=control.max!)return cmd;
 }
 throw Error('无效地图命令，请用 describe 查看控件、取值和范围');
}

export const featureTool=(id:string)=>'nomos_map_'+id.replaceAll('-','_');
export function commandOwner(cmd:PanelCommand){
 if(cmd.kind==='blend')return 'blend';
 if(cmd.kind==='setting')return features.find(item=>item.keys.includes(cmd.key))?.id;
}
