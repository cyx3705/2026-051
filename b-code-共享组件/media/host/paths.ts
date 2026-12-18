import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=import.meta.url.startsWith('file:')?dirname(fileURLToPath(import.meta.url)):'.';
// Entry files live under each mode's dist/ or source directory.
export const CODE=resolve(here,'..');
export const ROOT=resolve(CODE,basename(CODE)==='media'?'../..':'..');
export const DATA=resolve(process.env.NOMOS_DATA_DIR||resolve(ROOT,'../2026-052-NomosCore/b-Data'));
const polityFiles=new Set(['history-regions.json','history-footprints.json','north-america-history.json',
 'polity-subdivision.json','westward-frontiers.json']);
export const historyAssetPath=(file:string)=>resolve(DATA,polityFiles.has(file)?'政权场':'区域场',file);
export const EXPORTS=resolve(ROOT,'b-Code/exports');
export let NOMOS_RENDER_URL=(process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047').replace(/\/+$/,'');
export function bindRenderOrigin(origin:string){NOMOS_RENDER_URL=origin;}
