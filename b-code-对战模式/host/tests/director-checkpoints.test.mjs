import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createReadStream} from 'node:fs';
import {readdir,stat} from 'node:fs/promises';
import {request} from 'node:http';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {createGunzip} from 'node:zlib';
import {build} from 'esbuild';
import {scratchDirectory} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';

const bundle=await build({
 stdin:{resolveDir:fileURLToPath(new URL('../../video',import.meta.url)),contents:`
  export {DirectorCheckpointStore,compactResumeScript} from './host/director-checkpoints.ts';
  export {parseBattleScript} from './contracts/battle-script.ts';
 `},bundle:true,platform:'node',format:'esm',write:false
});
const {DirectorCheckpointStore,compactResumeScript,parseBattleScript}=await import(
 'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const script=parseBattleScript('battle France vs Germany');

test('director streams a grid larger than the ordinary 256 MiB transfer limit without changing its bytes',async()=>{
 const store=new DirectorCheckpointStore(join(scratchDirectory(),'large-grid'));
 const chunk=Buffer.alloc(1024*1024),count=257,expected=createHash('sha256');
 const entry=await store.save(script,0,20,async url=>{
  const req=request(url,{method:'POST',headers:{'Content-Length':count*chunk.length}});
  const response=once(req,'response');
  for(let i=0;i<count;i++){
   chunk.writeUInt32LE(i);
   expected.update(chunk);
   if(!req.write(chunk))await once(req,'drain');
  }
  req.end();
  const [res]=await response;
  res.resume();
  assert.equal(res.statusCode,204);
  return true;
 },true);
 const file=join(store.dir,entry.file);
 assert.equal(entry.bytes,(await stat(file)).size);
 const actual=createHash('sha256');
 for await(const bytes of createReadStream(file).pipe(createGunzip()))actual.update(bytes);
 assert.equal(actual.digest('hex'),expected.digest('hex'));
});

test('rejected or interrupted checkpoint uploads leave the previous checkpoint readable',async()=>{
 const store=new DirectorCheckpointStore(join(scratchDirectory(),'failed-grid'));
 const payload=Buffer.from('previous checkpoint');
 const previous=await store.save(script,0,20,async url=>(await fetch(url,{method:'POST',body:payload})).ok,true);
 await assert.rejects(store.save(script,0,40,async url=>{
  const req=request(url,{method:'POST',headers:{'Content-Length':1024**3+1}});
  const response=once(req,'response');
  req.end();
  const [res]=await response;
  res.resume();
  assert.equal(res.statusCode,413);
  return true;
 },true),/Incomplete director checkpoint/);
 await assert.rejects(store.save(script,0,40,async url=>{
  const req=request(url,{method:'POST',headers:{'Content-Length':4096}});
  req.on('error',()=>{});
  try{
   req.write('partial');
   for(let n=0;!(await readdir(store.dir)).some(f=>f.endsWith('.tmp'));n++){
    assert(n<200,'checkpoint write never started');
    await delay(10);
   }
  }finally{req.destroy();}
  throw Error('capture interrupted');
 },true),/capture interrupted/);
 assert.deepEqual((await readdir(store.dir)).sort(),[previous.file,'index.json'].sort());
 const hit=await store.findBest(script,40,0);
 assert.equal(hit.entry.id,previous.id);
 assert.deepEqual(hit.data,payload);
});

test('a political anchor retains earlier breakaway geometry for epoch planning',()=>{
 const part=[[[[0,0],[1,0],[0,1],[0,0]]]];
 const split={time:1,duration:2,split:{id:'West'},settlement:{countryBorders:{West:part,East:part}}};
 const treaty={time:3,duration:2,settlement:{countryBorders:{West:[],East:part}}};
 const annex={time:5,duration:2,settlement:{pointTransfer:{sources:['East'],to:'Other',create:false}}};
 const {transitions}=compactResumeScript({...script,transitions:[split,treaty,annex]},7);
 assert.deepEqual(transitions[0].settlement.countryBorders,{West:part});
 assert.deepEqual(transitions[1].settlement.countryBorders,treaty.settlement.countryBorders);
 assert.equal(transitions[2],annex);
});
