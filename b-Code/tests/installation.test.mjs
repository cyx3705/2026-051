import {scratchDirectory} from '../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ensureHostHandle} from '../../../2026-052-NomosCore/b-code-图引擎/dist/host-client.js';
import {root,manifest} from '../install.mjs';

test('NOMOS-MODULE-006 all seven modules detach and return without restarting Core',{timeout:90000},async t=>{
 const runtimeDir=await mkdtemp(join(scratchDirectory(),'nomos-install-'));
 const modules=Object.entries(manifest.moduleRoots);
 assert.equal(new Set(modules.map(([,dir])=>dir)).size,7);
 const modes=[];
 for(const [id,dir] of modules){
  const file=resolve(root,dir,'module.json');
  const def=JSON.parse(await readFile(file,'utf8'));
  assert.equal(def.id,id);
  if(def.entry)modes.push(file);
  const entry=def.entry?resolve(root,dir,def.contributes.server):resolve(root,dir,'dist/module.js');
  if(!def.components){
   const recipe=JSON.parse(await readFile(entry+'.hot.json','utf8'));
   const inputs=Object.keys(recipe.inputs);
   assert.ok(inputs.some(path=>path.startsWith(resolve(root,dir))));
   assert.ok(inputs.every(path=>!path.includes('2026-053-')&&!path.includes('051-NomosStudio')));
  }
 }
 await writeFile(join(runtimeDir,'modes.json'),JSON.stringify(modes));
 const host=await ensureHostHandle('http://127.0.0.1:1',{runtimeDir});
 t.after(async()=>{await host.close();await rm(runtimeDir,{recursive:true,force:true,maxRetries:5});});
 const get=async path=>(await fetch(host.url+path)).json();
 const initial=await get('/health');
 const ids=modules.map(([id])=>id);
 assert.deepEqual(initial.modules,ids);
 const catalog=await get('/modes?tools');
 const tools=catalog.catalog.flatMap(m=>m.tools);
 assert.equal(tools.length,57);
 assert.equal(tools.filter(t=>t.name==='nomos_history_photo').length,1);
 for(const id of ids){
  for(const action of ['disable','enable']){
   const result=await (await fetch(host.url+'/mcp',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:1,method:'tools/call',params:{name:'nomos_modules',arguments:{action,id}}})})).json();
   assert.equal(result.result.isError,undefined);
   const wanted=action==='disable'?ids.filter(key=>key!==id):ids;
   for(let i=0;i<60;i++){
    const state=await get('/modes?tools');
    assert.deepEqual(state.issues,[]);
    if(state.catalog.length===wanted.length)break;
    await delay(100);
   }
   const health=await get('/health');
   assert.equal(health.pid,initial.pid);
   assert.deepEqual(health.modules,wanted);
   const state=await get('/modes?snapshot&tools');
   assert.deepEqual(state.catalog,catalog.catalog.filter(m=>wanted.includes(m.id)));
   const publicTools=state.catalog.flatMap(m=>m.tools).concat(state.controlTools);
   const listing=await (await fetch(host.url+'/mcp',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({id:2,method:'tools/list'})})).json();
   const byName=(a,b)=>a.name.localeCompare(b.name);
   assert.deepEqual(listing.result.tools.sort(byName),publicTools.sort(byName));
  }
 }
});
