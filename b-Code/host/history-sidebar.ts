import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {ROOT} from '../src/paths.js';
import {westwardProjectPath} from '../contracts/project.js';
import {validateSidebar} from '../contracts/history-sidebar.js';

export const sidebarFile=join(ROOT,dirname(westwardProjectPath),'sidebar.json');
export async function readHistorySidebar(){
 return validateSidebar(JSON.parse(await readFile(sidebarFile,'utf8')));
}
