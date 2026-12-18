import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { mkdir, copyFile, readFile, rm } from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import { resolve } from 'node:path';

const host = import.meta.dirname;
const root = resolve(host, '..');
const coreRoot = resolve(process.env.NOMOS_CORE_DIR || resolve(root, '../../2026-052-NomosCore'));
const battleViewer = resolve(root, 'video/viewer');
const solverRoot = resolve(root, 'solver');
const webOut = resolve(host,'dist/mode');
const {moduleBuild}=await import(pathToFileURL(resolve(coreRoot,'b-code-图引擎/host/module-build.ts')).href);
const builder=moduleBuild(resolve(host,'dist/module.js'));

const cudaInputs = await Promise.all([
  'src/frontline_cuda.cu',
  'src/frontline_frame.hpp',
  'include/thread_pool.hpp',
  'Build-Cuda.ps1',
].map(name => readFile(resolve(solverRoot, name))));
const cudaHash = createHash('sha256').update(Buffer.concat(cudaInputs)).digest('hex');

if (process.platform === 'win32' && process.env.NOMOS_FRONT_SOLVER !== 'cpu') {
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve(solverRoot, 'Build-Cuda.ps1'), '-IfNeeded'],
    { stdio: 'inherit', windowsHide: true },
  );
}

await mkdir(webOut, { recursive: true });
await build({entryPoints:[resolve(host,'viewer/mode.css')],write:false,logOverride:{'css-syntax-error':'error'}});
await copyFile(resolve(host,'viewer/mode.css'),resolve(webOut,'mode.css'));
await copyFile(resolve(host,'viewer/tools.css'),resolve(webOut,'tools.css'));
await copyFile(resolve(host,'viewer/tools.html'),resolve(webOut,'tools.html'));
const browserOptions={
 outdir:webOut,bundle:true,format:'esm',target:'es2022',
 define:{NOMOS_MAPLAB_LOGO:JSON.stringify('data:image/svg+xml;base64,'+
  (await readFile(resolve(root,'../z-MapLab账号/logo.svg'))).toString('base64'))},
};
await builder.build({...browserOptions,entryPoints:{
 battle:resolve(host,'viewer/plugin.ts'),tools:resolve(host,'viewer/tools.ts'),
 'combat-countries-worker':resolve(battleViewer,'combat-countries-worker.ts'),
 'frontline-worker':resolve(battleViewer,'frontline-worker.ts'),
 'frontline-export-worker':resolve(battleViewer,'frontline-export-worker.ts'),
 'record-worker':resolve(root,'../b-code-共享组件/viewer/record-worker.ts'),
}});

// Battle module and command-line entries
const nodeEntries = Object.fromEntries(
  ['module', 'cli', 'export', 'mcp', 'cuda-worker'].map(n => [
    n,
    n === 'cuda-worker' ? resolve(root, 'video/host/cuda-worker.ts') : resolve(host, 'src', n + '.ts'),
  ]),
);
await builder.build({
  entryPoints: nodeEntries,
  outdir: resolve(host, 'dist'),
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  target: 'node24',
  define: {
    NOMOS_CUDA_FILENAME: JSON.stringify('frontline-cuda-' + cudaHash + '.node'),
  },
  sourcemap: true,
});

// A successful module build retires the old executable entry and source map.
for(const file of ['server.js','server.js.map'])await rm(resolve(host,'dist',file),{force:true});

await builder.finish(['mode.css','tools.css','tools.html'].map(file=>[resolve(host,'viewer',file),resolve(webOut,file)]));
