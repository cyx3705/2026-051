import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {historicalModeId,parseHistoricalProject,type HistoryProjectInfo} from '../contracts/project.js';
import {ROOT} from '../../b-code-共享组件/media/host/paths.js';
import {resolveHistory} from './history-shots.js';
import {readHistorySidebar} from './history-sidebar.js';

// MODE-HISTORY-064. Only direct production folders can register. Network
// requests select a known topic id, never a filesystem path.
async function historyProjects(root=join(ROOT,'z-视频')){
 const projects=new Map<string,{info:HistoryProjectInfo;path:string;project:ReturnType<typeof parseHistoricalProject>}>();
 for(const dir of (await readdir(root,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  if(!dir.isDirectory())continue;
  const path=join(root,dir.name,'project.json');
  const source=await readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!source)continue;
  const raw=JSON.parse(source.replace(/^\uFEFF/,''));
  if(raw?.modeId!==historicalModeId||raw.payload?.topicId===undefined)continue;
  const project=parseHistoricalProject(raw);
  const {topicId:id,regionCountry:country,direction,title}=project.payload;
  if(!country||!direction)throw Error('历史专题须指定政权和编排参数 '+id);
  if(projects.has(id))throw Error('历史专题编号重复 '+id);
  projects.set(id,{info:{id,country,home:direction.home,title},path,project});
 }
 return projects;
}

export async function listHistoryProjects(root?:string){
 return Array.from((await historyProjects(root)).values(),p=>p.info);
}

export async function openHistoryProject(id:string,root?:string){
 const entry=(await historyProjects(root)).get(id);
 if(!entry)throw Error('未注册的历史专题 '+id);
 const {project,path:projectPath}=entry;
 const t=project.payload;
 t.sidebar??=await readHistorySidebar(projectPath);
 await resolveHistory(t);
 return {project,projectPath,previewUrl:'/?mode=historical-map&history='+id};
}
