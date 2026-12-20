import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

test('NOMOS-FIELD-IDENTITY-001 viewer uses registered groups and layer bindings',()=>{
  const modules=resolve(import.meta.dirname,'../..');
  const core=resolve(process.env.NOMOS_CORE_DIR||resolve(modules,'../2026-052-NomosCore'));
  execFileSync(process.execPath,['b-code-图引擎/tests/field-registry.mjs'],{
    cwd:core,env:{...process.env,NOMOS_MODULES_DIR:modules},stdio:'inherit'
  });
});
