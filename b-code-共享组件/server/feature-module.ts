import type {HostTool,ModuleManager} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {features} from '../contracts/features.js';
import {viewerTool,featureTool,commandOwner,checkCommand,commandSchema} from '../contracts/viewer-tools.js';

export function activate({id,modules}:{id:string;modules:ModuleManager}){
 const feature=features.find(item=>item.id===id);
 if(!feature)throw Error('未声明的地图组件 '+id);
 const {keys,label}=feature;
 const writable=keys.length>0||id==='blend';
 const command={...commandSchema,properties:{...commandSchema.properties,kind:{enum:[id==='blend'?'blend':'setting']},
  ...(keys.length?{key:{enum:keys}}:{})}};
 return {tools:[{
  definition:{name:featureTool(id),description:label+'。status 查看状态，停用或恢复使用 nomos_modules，id=shared，component='+id+'。'+
   (writable?'execute 修改 '+(keys.join('、')||'blend')+'，参数范围见 nomos_viewer 的 describe。':''),
   inputSchema:{type:'object',required:['action'],properties:{
    action:{enum:writable?['status','execute']:['status']},viewer:{type:'string'},...(writable?{command}:{})}}},
  async call({action,viewer,command},_,signal){
   if(action==='status'&&viewer===undefined){
    const state=modules.list().flatMap(m=>m.components??[]).find(item=>item.id===id);
    return {content:[{type:'text',text:JSON.stringify({...state,keys})}]};
   }
   if(action!=='status'&&(action!=='execute'||!writable||commandOwner(checkCommand(command))!==id))
    throw Error('命令不属于当前模块 '+id);
   return modules.invoke(viewerTool,{action,viewer,command},signal);
  }
 }] satisfies HostTool[]};
}
