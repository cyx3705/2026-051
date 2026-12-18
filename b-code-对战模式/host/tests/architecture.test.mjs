import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const CODE_DIRS = ['solver', 'video', 'host'];
const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.cpp', '.hpp', '.cu', '.py', '.ps1', '.html', '.css', '.json']);
const EXCLUDE_DIRS = new Set(['build', 'dist', 'web-dist', 'runtime', 'node_modules', '__pycache__', 'tests']);

async function walkSourceFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      out.push(...await walkSourceFiles(join(dir, entry.name)));
    } else {
      const dot = entry.name.lastIndexOf('.');
      if (dot >= 0 && SOURCE_EXT.has(entry.name.slice(dot))) {
        out.push(join(dir, entry.name));
      }
    }
  }
  return out;
}

test('zero legacy 2026-047-Nomos and experiment tokens across battle source layers', async () => {
  const forbidden = [
    '2026-047-Nomos',
    'BoundaryExperiment',
    'BoundaryLibrary',
    'EuropeMediterranean',
    'NomosExperiment',
    'b-code-工作流宿主',
  ];
  for (const dirName of CODE_DIRS) {
    const files = await walkSourceFiles(join(ROOT, dirName));
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      for (const token of forbidden) {
        assert.equal(
          text.includes(token),
          false,
          `Forbidden legacy token "${token}" found in ${file}`,
        );
      }
    }
  }
});

test('no duplicated NomosCore engine sources inside the battle module', () => {
  const mustNotExist = [
    'host/viewer/main.ts',
    'host/viewer/public',
    'host/viewer/map-tools.ts',
    'host/viewer/panel-shell.ts',
    'host/viewer/viewer-preferences.ts',
    'host/viewer/gpu.ts',
    'host/viewer/globe.ts',
    'host/src/base-runtime.ts',
    'host/src/map-service.ts',
    'solver/src/engine.cpp',
    'solver/build/NomosCompute.exe',
  ];
  for (const rel of mustNotExist) {
    assert.equal(existsSync(join(ROOT, rel)), false, `Core duplicate must not exist: ${rel}`);
  }
});

test('manifest activeRoots match visible a-/b-/z- directories', async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, '../project.manifest.json'), 'utf8'));
  const entries = (await readdir(join(ROOT,'..'), { withFileTypes: true }))
    .filter(e => (e.isDirectory() || e.isSymbolicLink()) && /^(a-|b-|z-)/.test(e.name))
    .map(e => e.name).filter(name=>!manifest.paths.localOnlyRoots.includes(name))
    .sort();
  assert.deepEqual([...manifest.paths.activeRoots].filter(p=>/^(a-|b-|z-)/.test(p)&&!manifest.paths.localOnlyRoots.includes(p)).sort(), entries);
});

test('NOMOS-MODULE-003 battle viewers cannot fall back to private interaction endpoints',async()=>{
 for(const dir of ['video/viewer','host/viewer']){
  for(const file of await walkSourceFiles(join(ROOT,dir)))if(file.endsWith('.ts')){
   assert.doesNotMatch(await readFile(file,'utf8'),/\/(?:live\/edit|arbitration|political-event)['"`?]/,file);
  }
 }
});

test('NOMOS-MODULE-001 Battle consumes the Core runtime without a private listener',async()=>{
 const dir=join(ROOT,'host');
 const manifest=JSON.parse(await readFile(join(ROOT,'module.json'),'utf8'));
 assert.equal(manifest.contributes.server,'host/dist/module.js');
 assert.ok(!('backend' in manifest));
 for(const root of [join(dir,'src'),join(ROOT,'video/host')]){
  for(const file of await walkSourceFiles(root))if(file.endsWith('.ts'))
   assert.doesNotMatch(await readFile(file,'utf8'),/createMapBaseRuntime|createServer\b|\.listen\(|:8053\b/,file);
 }
});
