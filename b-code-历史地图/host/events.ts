import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {join} from 'node:path';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import {historicalEventsPath,parseHistoricalEventField} from '../contracts/project.js';

export async function readHistoricalEventField(){
 const source=await readFile(join(DATA,historicalEventsPath),'utf8').catch((error:NodeJS.ErrnoException)=>{
  if(error.code==='ENOENT')return null;
  throw error;
 });
 return parseHistoricalEventField(source===null?{schemaVersion:1,events:[]}:JSON.parse(source.replace(/^\uFEFF/,'')));
}
