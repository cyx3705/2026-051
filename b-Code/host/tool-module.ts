import {join} from 'node:path';
import {defineToolModule} from '../../../2026-053-NomosBattle/b-code-对战宿主/contracts/tool-sdk.js';
import {ROOT} from '../src/paths.js';
import {historicalDateAt,historicalModeId,parseHistoricalProject,westwardProjectPath} from '../contracts/project.js';
import {readWestwardProject} from './video-mode.js';

const fixture={modeId:historicalModeId,schemaVersion:1,payload:{
 title:'测试时间轴',startDate:'2000-02-28',endDate:'2000-03-01',duration:3,fps:24,resolution:[640,360],viewBounds:[-124,24,-66,50],
}};

export default defineToolModule({
 id:historicalModeId,label:'历史地图',version:'1.0.0',hostMajor:1,groups:{project:'项目与时间轴'},
 mcpTool:{name:'nomos_historical_map',description:'历史地图视频工作流。list 查看操作，describe 展开契约，call 读取正片项目或校验时间轴。'},
 methods:[{
  id:'westwardProject',group:'project',label:'打开美国西进',description:'读取美国西进项目和可用于导出的项目路径。',
  version:'1.0.0',map:'历史地图视频',mcp:'nomos_get_westward_project',inputSchema:{type:'object',properties:{},additionalProperties:false},
  outputSchema:{type:'object',properties:{project:{type:'object'},projectPath:{type:'string'},previewUrl:{type:'string'}}},
  notes:['用 nomos_compile_video 的 project 参数导出。事件场从 b-Data/事件场/historical-events.json 读取。'],
  async run(){return {project:await readWestwardProject(),projectPath:join(ROOT,westwardProjectPath),previewUrl:'/?history=westward-expansion'};},
 },{
  id:'validateProject',group:'project',label:'校验历史地图项目',description:'核对日期、镜头范围与导出参数，可查询指定视频秒数的公历日期。',
  version:'1.0.0',mcp:'nomos_validate_historical_project',
  inputSchema:{type:'object',required:['project'],additionalProperties:false,properties:{project:{type:'object'},time:{type:'number'}}},
  outputSchema:{type:'object',properties:{ok:{type:'boolean'},duration:{type:'number'},date:{type:'string'}}},
  examples:[{id:'leap-day',label:'跨闰日时间轴',args:{project:fixture,time:1},expect:{ok:true,duration:3,date:'2000-02-29'}}],
  run(args){
   const {payload}=parseHistoricalProject(args?.project);
   return {ok:true,duration:payload.duration,date:historicalDateAt(payload,args?.time??0)};
  },
 }],
});
