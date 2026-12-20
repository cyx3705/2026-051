import test from 'node:test';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

test('NOMOS-CACHE-002 shared cache registry', () => {
  const root = resolve(import.meta.dirname,'../..');
  const core = process.env.NOMOS_CORE_DIR || resolve(root,'../2026-052-NomosCore');
  execFileSync(process.execPath,['b-缓存库/tests/contract.mjs'],{
    cwd:core,env:{...process.env,NOMOS_MODULES_DIR:root},stdio:'inherit'
  });
});
