import {readFile,readdir} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {historicalModeId,parseHistoricalProject,type HistoryProjectInfo} from '../contracts/project.js';
import {ROOT} from '../../b-code-共享组件/media/host/paths.js';
import {resolveHistory} from './history-shots.js';
import {readHistorySidebar} from './history-sidebar.js';

async function optionalJson(path:string){
 const source=await readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;});
 if(typeof source==='string')return JSON.parse(source.replace(/^\uFEFF/,''));
}

// MODE-HISTORY-070. A feature folder can supply just the timeline markers.
// Both formats use the same parser. Never silently merge two authoring files.
export async function historySource(dir:string){
 const name=basename(dir);
 const projectPath=join(dir,'project.json'),markerPath=join(dir,'script.json');
 const raw=await optionalJson(projectPath);
 const markers=name.startsWith('[正片]')?await optionalJson(markerPath):undefined;
 let path=projectPath,source=raw;
 if(markers!==undefined){
  if(raw!==undefined)throw Error(name+' 不能同时使用 script.json 和 project.json');
  const title=name.slice('[正片]'.length);
  if(!markers?.topicId||markers.title!==undefined&&markers.title!==title)throw Error(name+' 历史标记须有专题编号且片名与目录一致');
  path=markerPath;
  source={modeId:historicalModeId,schemaVersion:1,payload:{
   fps:30,resolution:[1920,1080],viewBounds:markers.direction?.windows?.[0],...markers,title,
   direction:{read:3,major:5,...markers.direction},
  }};
 }
 if(source?.modeId!==historicalModeId||source.payload?.topicId===undefined)return;
 const project=parseHistoricalProject(source);
 const {topicId:id,regionCountry:country,direction,title}=project.payload;
 if(!id||!country||!direction)throw Error('历史专题须指定政权和编排参数 '+id);
 return {info:{id,country,home:direction.home,title},path,project};
}

type Source=NonNullable<Awaited<ReturnType<typeof historySource>>>;
// MODE-HISTORY-064. Only direct production folders can register. Network
// requests select a known topic id, never a filesystem path.
async function historyProjects(root=join(ROOT,'z-视频')){
 const projects=new Map<string,Source>();
 for(const dir of (await readdir(root,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  if(!dir.isDirectory())continue;
  const item=await historySource(join(root,dir.name));
  if(!item)continue;
  const {id}=item.info;
  if(projects.has(id))throw Error('历史专题编号重复 '+id);
  projects.set(id,item);
 }
 return projects;
}

export async function listHistoryProjects(root?:string){
 return Array.from((await historyProjects(root)).values(),p=>p.info);
}

async function openSource({project,path:projectPath,info}:Source){
 const t=project.payload;
 t.sidebar??=await readHistorySidebar(projectPath);
 await resolveHistory(t);
 return {project,projectPath,previewUrl:'/?mode=historical-map&history='+info.id};
}

export async function readHistoryFolder(dir:string){
 const entry=await historySource(dir);
 if(entry)return openSource(entry);
}

export async function openHistoryProject(id:string,root?:string){
 const entry=(await historyProjects(root)).get(id);
 if(!entry)throw Error('未注册的历史专题 '+id);
 return openSource(entry);
}

export async function registeredSource(id:string){
 return (await historyProjects()).get(id);
}
