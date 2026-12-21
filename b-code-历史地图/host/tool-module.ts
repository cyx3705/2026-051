import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {CODE} from '../../b-code-共享组件/media/host/paths.js';
import {inspectLand,landTitle,landChanges,parcelEvent,type Atlas} from '../contracts/history-land.js';
import {sidebarAt,validateSidebar} from '../contracts/history-sidebar.js';
import {usesUsLand,westwardId} from '../contracts/westward.js';
import {landViews,type HistoricalEvent} from '../contracts/project.js';
import type {HostTool} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {historyTools as names} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import type {historyExports} from './history-exports.js';
import {readHistoricalEventField} from './events.js';
import {journeyAt} from '../contracts/journey.js';
import {filmDuration,openingFrames} from '../contracts/history-opening.js';
import {resolveHistory} from './history-shots.js';
import {listHistoryProjects,openHistoryProject} from './history-projects.js';
import {historicalDateAt,historicalModeId,parseHistoricalProject} from '../contracts/project.js';

const fixture={modeId:historicalModeId,schemaVersion:1,payload:{
 title:'测试时间轴',startDate:'2000-02-28',endDate:'2000-03-01',duration:3,fps:24,resolution:[640,360],viewBounds:[-124,24,-66,50],
}};

const history={
 id:historicalModeId,label:'历史地图',version:'1.0.0',hostMajor:1,groups:{project:'项目与时间轴'},
 mcpTool:{name:'nomos_historical_map',description:'历史地图。list 查看操作，describe 查看参数，call 执行指定操作。'},
 methods:[{
  id:'listProjects',group:'project',label:'列出历史专题',description:'列出视频目录中的历史剧本、专题编号、政权与国家代码。',
  version:'1.0.0',mcp:names.list,inputSchema:{type:'object',properties:{},additionalProperties:false},
  outputSchema:{type:'object',properties:{projects:{type:'array',items:{type:'object'}}}},
  async run(){return {projects:await listHistoryProjects()};},
 },{
  id:'openProject',group:'project',label:'打开历史专题',description:'按专题编号读取视频目录剧本，返回编排后的时间轴与预览地址。',
  version:'1.0.0',mcp:names.open,inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false},
  outputSchema:{type:'object',properties:{project:{type:'object'},projectPath:{type:'string'},previewUrl:{type:'string'}}},
  async run(args){return openHistoryProject(args.id);},
 },{
  id:'westwardProject',group:'project',label:'打开美国西进',description:'读取美国西进剧本和编排后的时间轴。',
  version:'1.0.0',map:'历史地图视频',mcp:names.westward,inputSchema:{type:'object',properties:{},additionalProperties:false},
  outputSchema:{type:'object',properties:{project:{type:'object'},projectPath:{type:'string'},previewUrl:{type:'string'}}},
  notes:['用 nomos_export_history 的 id 参数导出。事件场从 b-Data/事件场/historical-events.json 读取。'],
  async run(){return openHistoryProject(westwardId);}
 },{
  id:'validateProject',group:'project',label:'校验历史地图项目',description:'核对日期、镜头范围与导出参数，可查询指定视频秒数的公历日期。',
  version:'1.0.0',mcp:names.validate,
  inputSchema:{type:'object',required:['project'],additionalProperties:false,properties:{project:{type:'object'},time:{type:'number'}}},
  outputSchema:{type:'object',properties:{ok:{type:'boolean'},duration:{type:'number'},date:{type:'string'}}},
  examples:[{id:'leap-day',label:'跨闰日时间轴',args:{project:fixture,time:1},expect:{ok:true,duration:3,date:'2000-02-29'}}],
  async run(args){
   const {payload}=parseHistoricalProject(args?.project);
   if(payload.direction)await resolveHistory(payload);
   return {ok:true,duration:payload.duration,date:historicalDateAt(payload,args?.time??0)};
  },
 }],
};

export default history;
const id={type:'string',description:'nomos_list_history_projects 返回的专题编号'};
const taskId={type:'string',description:'nomos_export_history 返回的任务编号'};
const schema=(properties:object,required:string[]=[])=>({type:'object',properties,required,additionalProperties:false});
const text=(value:unknown)=>({content:[{type:'text',text:JSON.stringify(value)}]});
const time={type:'number',minimum:0,description:'正文秒数，不含片头'};
function day(value:string){
 if(!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw Error('日期须为有效的 YYYY-MM-DD');
 return value;
}
async function events({id,from,to,series,query,offset=0,limit=50}:any){
 if(from!==undefined)day(from);
 if(to!==undefined)day(to);
 if(from&&to&&from>to)throw Error('起始日期晚于结束日期');
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('无效的分页范围');
 const source=id===undefined?(await readHistoricalEventField()).events:(await openHistoryProject(id)).project.payload.events??[];
 const needle=String(query??'').toLowerCase();
 const rows=source.filter(e=>(!from||e.date>=from)&&(!to||e.date<=to)&&(!series||e.series===series)&&
  (!needle||[e.id,e.title,e.description].join(' ').toLowerCase().includes(needle)));
 return {schemaVersion:1,total:rows.length,events:rows.slice(offset,offset+limit),next:offset+limit<rows.length?offset+limit:undefined};
}
async function land({id,query='',view='changes',offset=0,limit=25}:any){
 if(!landViews.includes(view)||typeof query!=='string')throw Error('无效的地块检索条件');
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('无效的分页范围');
 const project=id===undefined&&view==='treaties'?undefined:(await openHistoryProject(id??westwardId)).project;
 if(project&&!usesUsLand(project.payload)&&view!=='treaties')throw Error('此专题没有北美地块史料');
 // These are the same merged atlas and captions that the viewer renders.
 const asset=async(name:string)=>JSON.parse(await readFile(join(CODE,'dist/mode',name+'.json'),'utf8'));
 const [atlas,parcels]:[Atlas,{events:HistoricalEvent[]}]=await Promise.all([asset('north-america-history'),asset('westward-parcels')]);
 if(atlas.version!==4||!atlas.features?.length)throw Error('北美土地专题版本不匹配');
 const captions=new Map(parcels.events.map(e=>[e.id,e]));
 const {items}=inspectLand(landChanges(atlas.features),captions,project?.payload??{startDate:'0001-01-01',endDate:'9999-12-31'},view,query);
 return {total:items.length,next:offset+limit<items.length?offset+limit:undefined,crosswalk:atlas.crosswalk,
  items:items.slice(offset,offset+limit).map(row=>{
   const {feature,...record}=row;
   const event=parcelEvent(row,captions);
   return {...record,id:feature.id,name:feature.name,title:landTitle(row,event),source:feature.source,
    evidence:feature.evidence,eventId:event?.id,description:event?.description,displayDate:event?.date??row.date};
  })};
}
async function sidebar({id,sidebar,date}:any){
 if((id===undefined)===(sidebar===undefined))throw Error('请提供专题 id 或右栏 sidebar，二选一');
 const source=sidebar??(await openHistoryProject(id)).project.payload.sidebar;
 if(!source)throw Error('该专题未配置右栏');
 const data=validateSidebar(source);
 return date===undefined?{sidebar:data}:{date,label:data.label,title:data.title,...sidebarAt(data,day(date))};
}

async function preview({id,time=0,eventId}:any){
 const {project,previewUrl}=await openHistoryProject(id);
 const t=project.payload;
 if(eventId!==undefined){
  const shot=t.shots?.find(s=>s.phase==='read'&&s.ids.includes(eventId));
  if(!shot)throw Error('该事件没有可预览的镜头');
  time=shot.start/t.fps;
 }
 if(!Number.isFinite(time)||time<0||time>t.duration)throw Error('预览位置超出正文时间轴');
 const frame=journeyAt(t,time);
 return {id,title:t.title,time,date:historicalDateAt(t,time),duration:t.duration,filmDuration:filmDuration(t),
  openingSeconds:openingFrames(t)/t.fps,fps:t.fps,resolution:t.resolution,camera:frame?.camera,phase:frame?.shot.phase,
  eventIds:frame?.shown,previewUrl:previewUrl+'&time='+time};
}

type Operation={id:string;mcp:string;description:string;inputSchema:object;run(args:any):Promise<unknown>};
export function createHistoryTools(queue:ReturnType<typeof historyExports>){
 const methods:Operation[]=[...history.methods,
  {id:'events',mcp:names.events,description:'按专题或共享事件场查询事件。可按日期、系列和关键词筛选，next 为下一页 offset。',
   inputSchema:schema({id,from:{type:'string'},to:{type:'string'},series:{type:'string'},query:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:1000}}),run:events},
  {id:'land',mcp:names.land,description:'按专题、图层和关键词查询北美地块史料，返回日期、出处和关联事件。默认美国西进。view=treaties 且不传 id 时按条约资料全时段查询。',
   inputSchema:schema({id,view:{enum:landViews},query:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100}}),run:land},
  {id:'sidebar',mcp:names.sidebar,description:'读取专题右栏或校验传入的右栏 JSON。传 date 查询当日简介和旗帜。校验后可将 sidebar 用作导出的 view.historySidebar，不改写原稿。',
   inputSchema:{...schema({id,sidebar:{type:'object'},date:{type:'string'}}),oneOf:[{required:['id']},{required:['sidebar']}]},run:sidebar},
  {id:'preview',mcp:names.preview,description:'按正文秒数或事件编号预览历史镜头，返回日期、相机、时长及可直接打开的预览地址。事件编号优先。',
   inputSchema:schema({id,time,eventId:{type:'string'}},['id']),run:preview},
  {id:'photo',mcp:names.photo,description:'按事件日拍摄普通地图，保存到视频目录 insets/<事件编号>.webp。默认以事件为中心，heightKm 指画面纵向公里数，俯仰与方位用度。仅新建图片，剧本标记单独维护。',
   inputSchema:schema({id,photos:{type:'array',minItems:1,maxItems:32,items:schema({
    eventId:{type:'string'},heightKm:{type:'number'},lon:{type:'number'},lat:{type:'number'},pitch:{type:'number'},bearing:{type:'number'}
   },['eventId','heightKm'])}},['id','photos']),run:({id,photos})=>queue.photo(id,photos)},
  {id:'export',mcp:names.export,description:'提交历史整片或事件切片导出。传专题 id 或完整 project，省略 slice 导出整片。用 nomos_history_export_status 查询进度。',
   inputSchema:{...schema({id,project:{type:'object'},view:{type:'object',description:'画面设置、相机和右栏覆盖'},musicClipId:{type:'string'},
     slice:schema({eventId:{type:'string'},seconds:{type:'number',exclusiveMinimum:0}},['eventId','seconds'])}),oneOf:[{required:['id']},{required:['project']}]},
   async run(args){return {...queue.start(args).task};}},
  {id:'status',mcp:names.status,description:'查询历史视频导出进度、输出路径或失败原因。',inputSchema:schema({taskId},['taskId']),run:queue.status},
  {id:'cancel',mcp:names.cancel,description:'取消指定历史视频导出，释放渲染资源。',inputSchema:schema({taskId},['taskId']),run:queue.cancel},
 ];
 const find=(id:string)=>{
  const method=methods.find(m=>m.id===id||m.mcp===id);
  if(!method)throw Error('未知历史地图操作 '+id);
  return method;
 };
 async function run(method:Operation,args:Record<string,unknown>){
  const spec=method.inputSchema as {required?:string[];properties:object};
  for(const key of spec.required??[])if(args[key]==null)throw Error('缺少参数 '+key);
  for(const key of Object.keys(args))if(!Object.hasOwn(spec.properties,key))throw Error('未知参数 '+key);
  if('id' in args&&(typeof args.id!=='string'||!args.id.trim()))throw Error('无效的专题编号');
  return method.run(args);
 }
 const tools:HostTool[]=methods.map(m=>({
  definition:{name:m.mcp,description:m.description,inputSchema:m.inputSchema},call:async args=>text(await run(m,args))
 }));
 tools.push({definition:{...history.mcpTool,inputSchema:schema({action:{enum:['list','describe','call']},operation:{type:'string'},arguments:{type:'object'}},['action'])},
  async call({action,operation,arguments:input}){
   if(action==='list')return text({operations:methods.map(({id,mcp,description})=>({id,mcp,description}))});
   const m=find(String(operation));
   if(action==='describe')return text({id:m.id,name:m.mcp,description:m.description,inputSchema:m.inputSchema});
   if(action!=='call')throw Error('未知操作');
   return text(await run(m,(input??{}) as Record<string,unknown>));
  }});
 return {tools,invoke:(id:string,input:Record<string,unknown>={})=>run(find(id),input)};
}
