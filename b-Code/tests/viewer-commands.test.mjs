import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const entry=fileURLToPath(new URL('../../b-code-共享组件/viewer/commands.ts',import.meta.url));
const {outputFiles:[bundle]}=await build({entryPoints:[entry],format:'esm',bundle:true,write:false});
const {connectCommands}=await import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
const quality=value=>({kind:'setting',key:'displayQuality',value});

function windowBridge(t){
 const original=Object.getOwnPropertyDescriptor(globalThis,'EventSource');
 let stream;
 globalThis.EventSource=class extends EventTarget{
  constructor(){super();stream=this;}
  close(){}
 };
 const calls=[];
 t.mock.method(globalThis,'fetch',async(path,{body,signal})=>{
  assert.equal(path,'/mcp');
  const {params}=JSON.parse(body);
  const {promise,resolve,reject}=Promise.withResolvers();
  calls.push({...params.arguments,name:params.name,resolve,reject,signal});
  await promise;
  return Response.json({result:{content:[]}});
 });
 const bridge=connectCommands(()=>({}),async()=>{},()=>[]);
 const ready=viewer=>stream.dispatchEvent(new MessageEvent('ready',{data:JSON.stringify({viewer,token:'token'})}));
 ready('first');
 t.after(()=>{
  bridge.close();
  if(original)Object.defineProperty(globalThis,'EventSource',original);
  else delete globalThis.EventSource;
 });
 return {bridge,calls,ready,stream};
}

test('NOMOS-MODULE-008 slider bursts leave room for receipts and retain the last value',async t=>{
 const {bridge,calls}=windowBridge(t);
 const first=bridge.execute(quality(.5));
 await Promise.resolve();
 const next=Array.from({length:40},(_,i)=>bridge.execute(quality(.55+i*.05)));
 await Promise.resolve();
 assert.equal(calls.length,1);
 calls[0].resolve();
 await first;
 assert.equal(calls.length,2);
 assert.equal(calls[1].name,'nomos_viewer');
 assert.deepEqual(calls[1].command,quality(2.5));
 calls[1].resolve();
 await Promise.all(next);
 assert.equal(calls.length,2);
});

test('NOMOS-MODULE-008 preserve other commands and recover after a failed tool',async t=>{
 const {bridge,calls}=windowBridge(t);
 const actions=[quality(1),{kind:'action',name:'alignNorth'},quality(2),
  {kind:'blend',value:{water:.8},enable:'water'},{kind:'blend',value:{water:0}}];
 const jobs=actions.map(bridge.execute);
 await Promise.resolve();
 calls[0].reject(Error('failed'));
 await assert.rejects(jobs[0],/failed/);
 for(let i=1;i<jobs.length;i++){
  assert.deepEqual(calls[i].command,actions[i]);
  calls[i].resolve();
  await jobs[i];
 }
});

test('NOMOS-MODULE-008 old slider updates cannot escape into a reconnected window',async t=>{
 const {bridge,calls,ready,stream}=windowBridge(t);
 const first=bridge.execute(quality(1));
 await Promise.resolve();
 const stale=bridge.execute(quality(2));
 stream.onerror();
 ready('second');
 const current=bridge.execute(quality(1.5));
 calls[0].resolve();
 await first;
 await assert.rejects(stale,/断开/);
 assert.equal(calls.length,2);
 assert.equal(calls[1].viewer,'second');
 assert.deepEqual(calls[1].command,quality(1.5));
 calls[1].resolve();
 await current;
});

test('NOMOS-MODULE-010 camera presets are shared by the toolbar, MCP and battle',async()=>{
 const {outputFiles:[source]}=await build({
  stdin:{resolveDir:fileURLToPath(new URL('../../',import.meta.url)),contents:`
   export * from './b-code-共享组件/contracts/view-presets.ts';
   export {commandSchema,checkCommand} from './b-code-共享组件/contracts/viewer-tools.ts';
   export {VIEWER_ACTIONS as battleActions} from './b-code-对战模式/host/contracts/panel.ts';
  `},format:'esm',bundle:true,write:false
 });
 const {VIEWER_ACTIONS:names,viewPresets,commandSchema,battleActions,checkCommand,resolveViewAction}=await import('data:text/javascript;base64,'+Buffer.from(source.contents).toString('base64'));
 assert.equal(new Set(names).size,viewPresets.length);
 assert.deepEqual(commandSchema.properties.name.enum,names);
 const camera={x:12,y:24,scale:50},globe={lon:1,lat:2,scale:1234};
 for(const name of names){
  assert.ok(battleActions.includes(name));
  assert.equal(checkCommand({kind:'action',name}).name,name);
  assert.ok(resolveViewAction(name,camera,globe));
 }
 assert.deepEqual(resolveViewAction('reset',camera,globe),{camera:{x:1100000,y:6150000,scale:6200},globePitch:16,bearing:0});
 for(const zoom of [1,100,10000])assert.deepEqual(resolveViewAction('view'+zoom,camera,globe).camera,{...camera,scale:20000/zoom});
 assert.deepEqual(resolveViewAction('alignNorth',camera,globe).flight,{...globe,bearing:0,pitch:0,durationMs:480});
 assert.equal(resolveViewAction('viewEurope',camera,globe).flight.scale,8200);
 assert.equal(resolveViewAction('viewGlobe',camera,globe).flight.scale,23500);
 assert.throws(()=>checkCommand({kind:'action',name:'bogus'}));
 assert.throws(()=>resolveViewAction('bogus',camera,globe));
});
