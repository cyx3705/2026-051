import {scratchDirectory} from '../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('NOMOS-MODULE-001 modes own independent entries without private servers',async()=>{
 const entries=[];
 for(const dir of ['b-code-拍照模式','b-code-历史地图']){
  const root=new URL('../../'+dir+'/',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('module.json',root),'utf8'));
  assert.ok(!('backend' in manifest));
  entries.push(new URL(manifest.contributes.server,root).href);
  assert.doesNotMatch(await readFile(new URL('host/module.ts',root),'utf8'),/createServer\b|\.listen\(|:8051\b/);
 }
 assert.notEqual(entries[0],entries[1]);
});

import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {historyTools,photoTools} from '../../b-code-共享组件/media/contracts/studio-tools.ts';

test('NOMOS-MODULE-003 Studio declares the same history and photo operations used in the browser',async t=>{
 const {activate}=await import('../../b-code-历史地图/dist/module.js');
 const {activate:activatePhoto}=await import('../../b-code-拍照模式/dist/module.js');
 const dir=await mkdtemp(join(scratchDirectory(),'nomos-history-tools-'));
 const life=new AbortController();
 const context={runtimeDir:dir,signal:life.signal,origin:'http://127.0.0.1:1'};
 const history=activate({...context,id:'historical-map'}),photo=activatePhoto({...context,id:'country-photo'});
 t.after(async()=>{life.abort();history.close();photo.close();await rm(dir,{recursive:true,force:true,maxRetries:5});});
 const names=m=>m.tools.map(t=>t.definition.name).sort();
 assert.deepEqual(names(history),[...Object.values(historyTools),'nomos_historical_map'].sort());
 assert.deepEqual(names(photo),[...Object.values(photoTools),'nomos_country_video'].sort());
 const call=async(name,args={})=>JSON.parse((await history.tools.find(t=>t.definition.name===name).call(args,[])).content[0].text);
 const {operations}=await call('nomos_historical_map',{action:'list'});
 assert.deepEqual(operations.map(op=>op.mcp).sort(),Object.values(historyTools).sort());
 const id='westward-expansion';
 assert.ok((await call(historyTools.list)).projects.some(p=>p.id===id));
 const {project}=await call(historyTools.open,{id});
 assert.deepEqual((await call(historyTools.westward)).project,project);
 const time=20;
 const frame=await call(historyTools.preview,{id,time});
 assert.equal(frame.date,(await call(historyTools.validate,{project,time})).date);
 assert.match(frame.previewUrl,/history=westward-expansion&time=20$/);
 const {sidebar}=await call(historyTools.sidebar,{id});
 assert.deepEqual((await call(historyTools.sidebar,{sidebar})).sidebar,sidebar);
 assert.ok((await call(historyTools.sidebar,{id,date:frame.date})).period);
 await assert.rejects(call(historyTools.sidebar,{sidebar:{}}),/栏目名/);
 const land=await call(historyTools.land,{id,view:'cessions',limit:1});
 assert.equal(land.items.length,1);
 assert.ok(land.items[0].title&&land.items[0].source);
 assert.equal(land.items[0].geometry,undefined);
 const events=await call(historyTools.events,{id,limit:2});
 assert.deepEqual(events.events.map(e=>e.id),project.payload.events.slice(0,2).map(e=>e.id));
 assert.equal(events.next,2);
 const eventId=project.payload.shots.find(shot=>shot.phase==='read').ids[0];
 assert.ok((await call(historyTools.preview,{id,eventId})).eventIds.includes(eventId));
 await assert.rejects(call(historyTools.events,{from:'2026-02-29'}),/日期/);
 await assert.rejects(call(historyTools.open,{id:'../project.json'}),/未注册/);
 await assert.rejects(call(historyTools.photo,{id,photos:[{eventId:'../outside',heightKm:50}]}),/未入镜/);
 assert.equal(history.busy(),false);
 await assert.rejects(call(historyTools.export,{id,project}),/二选一/);
 await assert.rejects(call(historyTools.export,{id,slice:{eventId,seconds:-1}}),/切片/);
 await assert.rejects(call(historyTools.status,{taskId:'../invalid'}),/编号/);
 const {taskId}=await call(historyTools.export,{id,slice:{eventId,seconds:1}});
 assert.ok(history.busy()&&!photo.busy());
 await assert.rejects(call(historyTools.export,{id}),/正在导出/);
 await call(historyTools.cancel,{taskId});
 for(let i=0;i<150&&history.busy();i++)await new Promise(resolve=>setTimeout(resolve,50));
 assert.equal((await call(historyTools.status,{taskId})).state,'cancelled');
 assert.ok(!history.busy()&&!photo.busy());
 const replacement=activate({...context,id:'historical-map'});
 const status=replacement.tools.find(t=>t.definition.name===historyTools.status);
 assert.equal(JSON.parse((await status.call({taskId},[])).content[0].text).state,'cancelled');
 replacement.close();
});

test('NOMOS-MODULE-003 the history and photo editors have no private business endpoints',async()=>{
 for(const name of ['entry','historical-map-mode','map-events','country-photo','photo-capitals']){
  const viewer=await readFile(new URL('../../'+(['country-photo','photo-capitals'].includes(name)?'b-code-拍照模式':'b-code-历史地图')+'/viewer/'+name+'.ts',import.meta.url),'utf8');
  assert.doesNotMatch(viewer,/historyProjectsEndpoint|westwardProjectEndpoint|historicalEventsEndpoint|countryPhotoEndpoint|photoCitiesPath|\/history-projects|\/westward-project/);
  assert.match(viewer,/callTool/);
 }
});
