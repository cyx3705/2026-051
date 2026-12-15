import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {ROOT} from '../src/paths.js';
import {westwardProjectPath} from '../contracts/project.js';
import {validateSidebar} from '../contracts/history-sidebar.js';

export const notesFile=join(ROOT,dirname(westwardProjectPath),'event-notes.json');
export const sidebarFile=join(ROOT,dirname(westwardProjectPath),'sidebar.json');
export async function readHistorySidebar(){
 return validateSidebar(JSON.parse(await readFile(sidebarFile,'utf8')));
}
type Note={date:string;title:string;detail:string;sources:string[]};
export type HistoryNotes=Record<string,Note>;

// At 1080p each row has room for one heading and five lines of body
// text. Count punctuation but ignore spacing in the editorial limits.
const length=(s:string)=>typeof s==='string'?[...s.replace(/\s/g,'')].length:0;
export function validateNotes(notes:HistoryNotes){
 if(!notes||typeof notes!=='object'||Array.isArray(notes))throw Error('西进事件说明应按事件 ID 索引');
 for(const [id,n] of Object.entries(notes)){
  if(!id.trim()||!n||!/^\d{4}-\d\d-\d\d$/.test(n.date)||!Number.isFinite(Date.parse(n.date))||
     new Date(n.date).toISOString().slice(0,10)!==n.date||
     length(n.title)<5||length(n.title)>18||length(n.detail)<65||length(n.detail)>96||
     /[\r\n]/.test(n.title+n.detail)||!/[。！？]$/.test(n.detail)||
     !Array.isArray(n.sources)||!n.sources.length||!n.sources.every(url=>URL.canParse(url)&&new URL(url).protocol==='https:'))
   throw Error('西进事件说明无效 '+id+'，标题 5–18 字，正文 65–96 字，需有史料链接');
 }
 return notes;
}

export async function readHistoryNotes():Promise<HistoryNotes>{
 return validateNotes(JSON.parse(await readFile(notesFile,'utf8')));
}
