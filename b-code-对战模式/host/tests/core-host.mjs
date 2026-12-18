import {resolve} from 'node:path';
const root=resolve(process.env.NOMOS_CORE_DIR||resolve(import.meta.dirname,'../../../../2026-052-NomosCore'));
export const serverEntry=resolve(root,'b-code-图引擎/dist/server.js');
export const modeDir=resolve(import.meta.dirname,'../../module.json');
