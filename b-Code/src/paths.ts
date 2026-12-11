import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=import.meta.url.startsWith('file:')?dirname(fileURLToPath(import.meta.url)):'.';
export const CODE=resolve(here,'..');
export const ROOT=resolve(CODE,'..');
export const DATA=resolve(process.env.NOMOS_DATA_DIR||resolve(ROOT,'..','2026-050-NomosData','b-Data'));
export const EXPORTS=resolve(CODE,'exports');
export const NOMOS_URL=(process.env.NOMOS_URL||'http://127.0.0.1:8047').replace(/\/+$/,'');
export const NOMOS_RENDER_URL=(process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8053').replace(/\/+$/,'');
