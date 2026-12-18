import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {ROOT} from '../../b-code-共享组件/media/host/paths.js';
import {westwardProjectPath} from '../contracts/project.js';
import {validateSidebar} from '../contracts/history-sidebar.js';

export const sidebarFile=join(ROOT,dirname(westwardProjectPath),'sidebar.json');
export async function readHistorySidebar(projectPath?:string){
 const file=projectPath?join(dirname(projectPath),'sidebar.json'):sidebarFile;
 const text=await readFile(file,'utf8').catch(e=>{if(!projectPath||e.code!=='ENOENT')throw e;});
 if(typeof text==='string')return validateSidebar(JSON.parse(text.replace(/^\uFEFF/,'')));
}
