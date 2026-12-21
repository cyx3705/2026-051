import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=import.meta.url.startsWith('file:')?dirname(fileURLToPath(import.meta.url)):'.';
// Entry files live under each mode's dist/ or source directory.
export const CODE=resolve(here,'..');
export const ROOT=resolve(CODE,basename(CODE)==='media'?'../..':'..');
export const DATA=resolve(process.env.NOMOS_DATA_DIR||resolve(ROOT,'../2026-052-NomosCore/b-Data'));
export function historyAssetPath(file:string){
 if(file.startsWith('polity-subdivision'))return resolve(DATA,'政权分区场',file);
 if(file.startsWith('province-history')||file==='history-state-changes.json')return resolve(DATA,'省份归属场',file);
 if(file.startsWith('treaty-history')||['westward-parcels.json','westward-disputes.json','north-america-history.json'].includes(file))
  return resolve(DATA,'事件场',file);
 if(file==='westward-frontiers.json')return resolve(DATA,'边界场',file);
 if(['composition.json','history-footprints.json'].includes(file))return resolve(DATA,'省份归属场','cache',file);
 throw Error('未登记的历史资料 '+file);
}
export const EXPORTS=resolve(ROOT,'b-Code/exports');
export let NOMOS_RENDER_URL=(process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047').replace(/\/+$/,'');
export function bindRenderOrigin(origin:string){NOMOS_RENDER_URL=origin;}

export async function readFrontiers(read:(path:string,encoding:'utf8')=>Promise<string>){
 const borders=JSON.parse(await read(historyAssetPath('westward-frontiers.json'),'utf8'));
 const disputes=JSON.parse(await read(historyAssetPath('westward-disputes.json'),'utf8'));
 for(const [slot,row] of disputes){
  if(!Number.isInteger(slot)||slot<0||slot>borders.features.length||row.kind!=='dispute')
   throw Error('争议区记录无效');
  borders.features.splice(slot,0,row);
 }
 return borders;
}
