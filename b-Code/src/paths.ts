import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=import.meta.url.startsWith('file:')?dirname(fileURLToPath(import.meta.url)):'.';
declare const NOMOS_STUDIO_CODE_RELATIVE:string|undefined;
export const CODE=resolve(here,typeof NOMOS_STUDIO_CODE_RELATIVE==='string'?NOMOS_STUDIO_CODE_RELATIVE:'..');
export const ROOT=resolve(CODE,'..');
export const DATA=resolve(process.env.NOMOS_DATA_DIR||resolve(ROOT,'..','2026-050-NomosData','b-Data'));
const polityFiles=new Set(['history-regions.json','history-footprints.json','north-america-history.json',
 'polity-subdivision.json','westward-frontiers.json']);
export const historyAssetPath=(file:string)=>resolve(DATA,polityFiles.has(file)?'政权场':'区域场',file);
export const EXPORTS=resolve(CODE,'exports');
export const NOMOS_RENDER_URL=(process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047').replace(/\/+$/,'');
