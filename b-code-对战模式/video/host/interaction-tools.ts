import type {ToolMethod} from '../../host/contracts/tool-sdk.js';
import {interactions,liveActions,arbitrationActions,politicalActions} from '../contracts/interaction-tools.js';
import type {BattleToolContext} from './tool-module.js';

const string={type:'string',minLength:1},bool={type:'boolean'},object={type:'object'};
const version={type:'integer',minimum:0};
const point={type:'array',items:{type:'number'},minItems:2,maxItems:2,description:'地图世界坐标 [x,y]，单位米'};
const selection={type:'object',required:['point','level'],properties:{point,level:{enum:[1,2]}}};
const parcel={...selection,properties:{...selection.properties,to:string,remove:bool,removeCut:bool,
 cut:{type:'object',required:['start','end','inside'],properties:{start:point,end:point,inside:point}}}};
const code={type:'string',pattern:'^[A-Z]{3}$'};
const codeMap={type:'object',additionalProperties:code};
const baseBorders={type:'object',description:'按国家 ID 索引的冻结多面边界'};
const common={group:'interaction',version:'1.0.0'};
const array=(items:object)=>({type:'array',items});
function checkAction(input:any,actions:readonly string[]){
 if(!actions.includes(input?.action))throw Error('未知操作，action 需要 '+actions.join(' / '));
}

export const interactionMethods:ToolMethod[]=[
 {
  ...common,id:interactions.live,mcp:interactions.live,label:'实时地图编辑',
  description:'在共享地图上执行一次编辑。先读 nomos_system_status 的 live 获取 session 与 frame。重试同一指令须复用 id。',
  inputSchema:{type:'object',required:['session','id','frame','action'],properties:{
   session:string,id:{...string,maxLength:100},frame:version,action:{enum:liveActions},
   args:{type:'object',description:'play/pause 无参数，playback_rate 用 rate，seek/rewind 用 time。draw 用 kind/from/to，situation 用 title/text/point，画面坐标为 0–1000。orders.items 使用世界坐标。arbitration 传当前局的仲裁命令。其他政治操作沿用对应对战指令参数。',
    properties:{rate:{type:'number',minimum:0.5,maximum:2},time:{type:'number',minimum:0},items:array(object),
     city:string,pickedWorld:point,kind:string,title:string,text:string,action:string,
     fieldStrength:{type:'number'},temperature:{type:'number'},temperatureMin:{type:'number'},surgeKm:{type:'number'}}}
  }},
  outputSchema:{type:'object',properties:{id:string,action:string,revision:version,frame:version,time:{type:'number'},description:string,value:{}}},
  run(input,context){
   checkAction(input,liveActions);
   if(input.args!==undefined&&(!input.args||typeof input.args!=='object'||Array.isArray(input.args)))throw Error('args 需要编辑参数对象');
   return (context as BattleToolContext).interactions.live.edit(input);
  }
 },
 {
  ...common,id:interactions.arbitration,mcp:interactions.arbitration,label:'冻结地图仲裁',
  description:'基于冻结快照计算仲裁草案。begin 需 time、script.meta、pair 或 factions、codes 或 baseBorders。后续使用返回的 session、revision。共享局写入请用实时地图编辑。',
  inputSchema:{type:'object',required:['action'],properties:{
   action:{enum:arbitrationActions},session:string,revision:version,since:version,closeReceipt:bool,
   time:{type:'number',minimum:0},script:{type:'object',required:['meta'],properties:{meta:object}},
   pair:{...array(string),minItems:2,maxItems:2},factions:{type:'object',properties:{red:array(string),blue:array(string)}},
   codes:{oneOf:[array(code),codeMap]},baseBorders,territoryCodes:codeMap,frozenRef:string,previewRef:string,
   frontline:array(point),occupation:object,candidateCodes:array(code),localFrontline:bool,
   statusQuoOnly:bool,confirmOnBegin:bool,mode:{enum:['terminal','switch']},subject:string,
   fromSide:{enum:['red','blue']},toSide:{enum:['red','blue','neutral']},exitReason:{enum:['peace','surrender']},
   selection,province:selection,editParcel:parcel,edits:array(parcel),
   editMode:{enum:['replace','replace_province','add','remove']},from:string,to:string
  }},
  outputSchema:{type:'object',description:'返回草案、变更版本、点选结果、省县列表或关闭回执，取决于 action。'},
  run(input,context){
   checkAction(input,arbitrationActions);
   return (context as BattleToolContext).interactions.arbitration.execute(input,{signal:context.signal});
  }
 },
 {
  ...common,id:interactions.political,mcp:interactions.political,label:'政治事件版图计算',
  description:'按省份、政权归属点与移交历史列省、投影吞并或分裂版图，不写入战局。list_provinces 需 country，direct_annex 需 from/to，split_country 需 country/newId。',
  inputSchema:{type:'object',required:['action'],properties:{
   action:{enum:politicalActions},country:string,code,codes:codeMap,baseBorders,from:string,to:string,fromCode:code,toCode:code,
   sources:array(string),merge:bool,time:{type:'number'},compactProjection:bool,pointHistory:array(object),
   newId:string,newName:string,direction:{enum:['east','west','north','south']},regions:array(selection)
  }},
  outputSchema:{type:'object',properties:{provinces:array(object),pointOwners:array({}),countryBorders:object,borders:array({}),sequence:object}},
  run(input,context){
   checkAction(input,politicalActions);
   return (context as BattleToolContext).interactions.arbitration.executePoliticalEvent(input,{signal:context.signal});
  }
 }
];
