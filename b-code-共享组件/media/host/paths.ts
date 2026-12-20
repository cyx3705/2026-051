import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=import.meta.url.startsWith('file:')?dirname(fileURLToPath(import.meta.url)):'.';
// Entry files live under each mode's dist/ or source directory.
export const CODE=resolve(here,'..');
export const ROOT=resolve(CODE,basename(CODE)==='media'?'../..':'..');
export const DATA=resolve(process.env.NOMOS_DATA_DIR||resolve(ROOT,'../2026-052-NomosCore/b-Data'));
export function historyAssetPath(file:string){
 if(file.startsWith('polity-subdivision'))return resolve(DATA,'控制等级场',file);
 if(file.startsWith('province-history')||file==='history-state-changes.json')return resolve(DATA,'省份归属场',file);
 if(file.startsWith('treaty-history')||file==='westward-parcels.json')return resolve(DATA,'事件场',file);
 if(['history-regions.json','history-footprints.json','north-america-history.json','westward-frontiers.json'].includes(file))
  return resolve(DATA,'政权属性场',file);
 throw Error('未登记的历史资料 '+file);
}
export const EXPORTS=resolve(ROOT,'b-Code/exports');
export let NOMOS_RENDER_URL=(process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047').replace(/\/+$/,'');
export function bindRenderOrigin(origin:string){NOMOS_RENDER_URL=origin;}
