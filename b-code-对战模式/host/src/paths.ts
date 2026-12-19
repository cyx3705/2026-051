import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultBgmDir } from '../../../b-code-共享曲库/server/music-library.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const CORE_ROOT = resolve(process.env.NOMOS_CORE_DIR || resolve(ROOT, '../../2026-052-NomosCore'));
export const HOST = resolve(ROOT, 'host');
export const WEB = resolve(HOST, 'dist/mode');
export const DATA = resolve(process.env.NOMOS_DATA_DIR || resolve(CORE_ROOT, 'b-Data'));
export const COMPUTE = resolve(CORE_ROOT, 'b-code-内核/build/NomosCompute.exe');
export const RUNTIME = resolve(process.env.NOMOS_BATTLE_RUNTIME_DIR || (process.env.NOMOS_RUNTIME_DIR ? resolve(process.env.NOMOS_RUNTIME_DIR,'modules/battle') : resolve(CORE_ROOT,'b-code-图引擎/runtime/modules/battle')));
export const EXPORTS = resolve(ROOT, '../z-视频');
export const BGM = resolve(process.env.NOMOS_BGM_DIR || defaultBgmDir(DATA));
