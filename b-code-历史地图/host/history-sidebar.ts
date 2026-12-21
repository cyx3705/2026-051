import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {validateSidebar} from '../contracts/history-sidebar.js';

export const sidebarFile=(projectPath:string)=>join(dirname(projectPath),'sidebar.json');
export async function readHistorySidebar(projectPath:string){
 const file=sidebarFile(projectPath);
 const text=await readFile(file,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;});
 if(typeof text==='string')return validateSidebar(JSON.parse(text.replace(/^\uFEFF/,'')));
}
