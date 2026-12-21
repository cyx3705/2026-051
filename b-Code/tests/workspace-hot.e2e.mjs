import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdtemp,readFile,realpath,rm,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,join,relative,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {core,root,manifest} from '../install.mjs';
import {ensureHostHandle} from '../../../2026-052-NomosCore/b-code-图引擎/dist/host-client.js';

// Never mutate a running installation. Build once in a private copy and use
// snapshot-only requests after edits, so polling cannot force a rebuild.
test('NOMOS-MODULE-007 source declarations, registry and open workspace hot swap',{timeout:210000},async t=>{
 const temp=await mkdtemp(join(tmpdir(),'nomos-workspace-'));
 const cache=process.platform==='win32'&&await stat('F:/').catch(()=>null)?await mkdtemp('F:/nomos-photo-test-'):undefined;
 if(cache)process.env.NOMOS_SELECTION_CACHE=cache;
 const modules=join(temp,'2026-051-NomosModules'),engine=join(temp,'2026-052-NomosCore');
 let host,browser;
 t.after(async()=>{
  await browser?.close();
  await host?.close();
  if(cache&&/^F:\/nomos-photo-test-[a-zA-Z0-9]+$/.test(cache))await rm(cache,{recursive:true,force:true,maxRetries:8});
  await rm(temp,{recursive:true,force:true,maxRetries:8,retryDelay:250});
 });
 const dataDir=await realpath(process.env.NOMOS_DATA_DIR||join(core,'b-Data'));
 for(const [from,to,folders] of [
  [root,modules,[...manifest.paths.sourceRoots,'tsconfig.json','z-MapLab账号/logo.svg','z-视频/[正片]昭昭天命/script.json','z-视频/[正片]昭昭天命/sidebar.json']],
  [core,engine,['b-code-图引擎','b-code-内核','b-算子库','b-组合场库','b-缓存库']]
 ]){
  for(const folder of [...folders,'node_modules','package.json','project.manifest.json']){
   await cp(join(from,folder),join(to,folder),{recursive:true,filter:file=>{
    const key=relative(from,file).replaceAll('\\','/');
    if(key==='b-code-内核/build')return true;
    if(key.startsWith('b-code-内核/build/'))return /^b-code-内核\/build\/(geos(\/.*)?|Nomos(Compute|Host)\.exe|Nomos(Operators|Ipc)\.node|field-module\.ts|[^/]+\.dll)$/.test(key);
    if(folder.startsWith('z-')||folder==='node_modules')return true;
    return !/^(dist|runtime|exports|build|z-.*|__pycache__|node_modules|b-Data|b-Backup)$/.test(basename(file));
   }});
  }
 }
 const zig=join(core,'b-code-内核/build/tools/ziglang',process.platform==='win32'?'zig.exe':'zig');
 if(!process.env.NOMOS_ZIG&&await stat(zig).catch(()=>null))process.env.NOMOS_ZIG=zig;
 Object.assign(process.env,{NOMOS_DATA_DIR:dataDir,NOMOS_CORE_DIR:engine,NOMOS_FRONT_SOLVER:'cpu',NOMOS_MODES:'',NOMOS_MODULE_AUTOBUILD:'1'});
 execFileSync(process.execPath,['b-Code/build.mjs'],{cwd:modules,stdio:'inherit'});
 host=await ensureHostHandle('http://127.0.0.1:1',{root:engine,dataDir});
 assert.ok(host.owned);
 const get=async path=>(await fetch(host.url+path)).json();
 const state=()=>get('/modes?snapshot&tools');
 const first=await get('/health'),baseline=await state();
 assert.equal(first.modules.length,7);
 assert.deepEqual(first.moduleErrors,[]);
 async function until(check){
  for(let i=0;i<100;i++){
   const data=await state();
   if(await check(data))return data;
   await delay(250);
  }
  assert.fail(JSON.stringify((await state()).issues));
 }
 const text=file=>readFile(join(modules,file),'utf8');
 const put=(file,value)=>writeFile(join(modules,file),value);
 const shared=manifest.moduleRoots.shared;
 const files=Object.values(manifest.moduleRoots).map(dir=>dir+'/module.json');
 const original=await Promise.all(files.map(text));
 browser=await chromium.launch({channel:'chromium'});
 const page=await browser.newPage({viewport:{width:860,height:600}});
 page.setDefaultTimeout(50000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
 page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,250));});
 t.after(()=>{if(errors.length)t.diagnostic(errors.join(' | '));});
 const directories=[];
 page.on('request',request=>{
  const url=new URL(request.url());
  if(url.pathname==='/modes'&&request.frame()===page.mainFrame())directories.push(url.search);
 });
 await page.goto(host.url+'/?panel=tools&mode=country-photo',{waitUntil:'domcontentloaded'});
 const frame=page.frameLocator('#panelContent iframe');
 const tools=frame.locator('#page-tools');
 await tools.locator('.mt-sync').filter({hasText:'已同步'}).waitFor();
 await page.evaluate(()=>{window.testMap=window.nomosMap;});
 assert.ok(directories.includes('?events'));
 const before=directories.length;
 await delay(3200);
 assert.deepEqual(directories.slice(before),[],'idle viewer must not poll the module directory');
 for(const [i,file] of files.entries()){
  const raw=JSON.parse(original[i]);
  await put(file,JSON.stringify({...raw,label:'changed-'+raw.id}));
 }
 await until(d=>d.catalog.length===7&&d.catalog.every(g=>g.label==='changed-'+g.id));
 await tools.locator('.mt-groups').getByText('changed-battle',{exact:true}).waitFor();
 await page.locator('.map-mode[aria-label="changed-battle"]').waitFor({state:'visible'});
 t.diagnostic('7 source module.json edits reached the host and live UI');
 await page.locator('.map-mode[aria-pressed=true]').waitFor();
 await page.evaluate(()=>{window.testMode=window.nomosMode;});
 const registry=shared+'/server/tools.ts',source=await text(registry);
 await put(registry,source.replace('地图偏好','registry-v2'));
 await until(d=>d.catalog[0].components.some(c=>c.label==='registry-v2'));
 await put(registry,source.replace('...features.map',"...features.filter(f=>f.id!=='about').map"));
 await until(d=>!d.panels.some(p=>p.id==='about')&&!d.catalog[0].tools.some(t=>t.name==='nomos_map_about'));
 await put(registry,source);
 await until(d=>d.panels.some(p=>p.id==='about')&&d.catalog[0].tools.some(t=>t.name==='nomos_map_about'));
 await put(registry,source.replace("id:'preferences'","id:'about'"));
 await until(d=>d.issues.some(i=>i.id==='shared')&&d.catalog[0].tools.length===baseline.catalog[0].tools.length);
 await put(registry,source);
 await until(d=>!d.issues.length);
 t.diagnostic('registry replacement, removal, restoration and invalid edit isolation passed');
 const panel=shared+'/ui/control-panel.ts',panelCode=await text(panel);
 await put(panel,panelCode+'\ndocument.documentElement.dataset.panelBuild="two";\n');
 await frame.locator('html[data-panel-build="two"] #page-tools:visible').waitFor();
 const css=shared+'/ui/control-panel.css',html=shared+'/ui/control-panel.html';
 await put(css,await text(css)+'\n:root{--panel-check:333}\n');
 await put(html,(await text(html)).replace('<body>', '<body data-shell="three">'));
 await frame.locator('body[data-shell="three"] #page-tools:visible').waitFor();
 assert.equal(await frame.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--panel-check').trim()),'333');
 t.diagnostic('control panel TS, CSS and HTML replaced in place');
 const entry=d=>d.viewers.find(c=>c.id==='workbench')?.entry;
 const bench=shared+'/viewer/workbench.ts',benchCode=await text(bench);
 await put(bench,benchCode+'\nconst broken = ;\n');
 await until(d=>d.issues.some(i=>i.id==='workbench')&&entry(d)===entry(baseline));
 for(const value of ['first','second']){
  await put(bench,benchCode.replace('const buttons=new Map', 'document.body.dataset.bench="'+value+'";const buttons=new Map'));
  await page.locator('body[data-bench="'+value+'"]').waitFor({state:'attached'});
  await tools.locator('.mt-sync').filter({hasText:'已同步'}).waitFor();
  assert.equal(await page.locator('.resize-handle').count(),8);
  assert.equal(await page.locator('.map-mode').count(),3);
  await page.locator('.map-mode[aria-pressed=true]').waitFor();
  assert(await page.evaluate(()=>!!window.nomosMode&&window.nomosMode===window.testMode));
  assert.equal(await page.evaluate(()=>!!window.testMap&&window.testMap===window.nomosMap),true);
 }
 await put(bench,benchCode);
 for(const [i,file] of files.entries())await put(file,original[i]);
 await until(d=>!d.issues.length&&entry(d)===entry(baseline)&&JSON.stringify(d.catalog)===JSON.stringify(baseline.catalog));
 await page.locator('.map-mode[aria-label="changed-battle"]').waitFor({state:'detached'});
 await page.locator('.map-mode[aria-pressed=true]').waitFor();
 await page.evaluate(()=>{window.testMode=window.nomosMode;});
 async function rpc(name,args){
  const data=await (await fetch(host.url+'/mcp',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:1,method:'tools/call',params:{name,arguments:args}})})).json();
  assert.ok(data.result&&!data.result.isError,JSON.stringify(data));
  return JSON.parse(data.result.content[0].text);
 }
 const toggle=(component,enabled)=>rpc('nomos_modules',{id:'shared',component,action:enabled?'enable':'disable'});
 const connected=async n=>until(async()=> (await rpc('nomos_viewer',{action:'list'})).length===n);
 const count=(selector,n)=>page.waitForFunction(([s,n])=>document.querySelectorAll(s).length===n,[selector,n]);
 await connected(1);
 const [previousViewer]=await rpc('nomos_viewer',{action:'list'});
 for(const [id,key] of [['commands','commandsBuild'],['window-manager','windowBuild']]){
  const file=shared+'/viewer/'+id+'.ts';
  await put(file,await text(file)+'\ndocument.body.dataset.'+key+'="live";\n');
  await page.waitForFunction(key=>document.body.dataset[key]==='live',key);
 }
 await count('.resize-handle',8);
 await until(async()=>{
  const viewers=await rpc('nomos_viewer',{action:'list'});
  return viewers.length===1&&viewers[0]!==previousViewer;
 });
 const {settings}=await rpc('nomos_viewer',{action:'status'});
 const receipt=await rpc('nomos_map_cities',{action:'execute',command:{kind:'setting',key:'cities',value:!settings.cities}});
 assert.equal(receipt.settings.cities,!settings.cities);
 assert.equal(await page.evaluate(()=>window.nomosMap.renderer.state.cities),!settings.cities);
 t.diagnostic('live commands and window manager swapped, MCP command applied to the active viewer');
 await toggle('workbench',false);
 await count('.map-mode',0);
 await tools.waitFor();
 await toggle('workbench',true);
 await count('.map-mode',3);
 await toggle('commands',false);
 await connected(0);
 await toggle('commands',true);
 await connected(1);
 await toggle('window-manager',false);
 await count('.resize-handle',0);
 await toggle('control-panel',false);
 await count('#panelContent iframe',0);
 await page.locator('#restoreControls').click();
 await tools.waitFor();
 await count('.resize-handle',0);
 await toggle('window-manager',true);
 await count('.resize-handle',8);
 await toggle(undefined,false);
 await count('.map-mode',0);
 await connected(0);
 await page.locator('#restoreControls').click();
 await tools.waitFor();
 await connected(1);
 await count('.map-mode',3);
 await count('.resize-handle',8);
 assert.ok(await page.evaluate(()=>window.testMode===window.nomosMode&&window.testMap===window.nomosMap));
 t.diagnostic('individual UI components and group restored without remounting map or mode');
 // DATA-065. The toolbar must drive the same renderer as the population layer.
 const building=page.locator('#mapToolsContent button[aria-label="建筑场"]');
 await building.waitFor({state:'attached'});
 if(await building.isEnabled()){
  const resources=new Set();
  const watch=request=>resources.add(new URL(request.url()).pathname);
  page.on('request',watch);
  if(await building.getAttribute('aria-pressed')!=='true')await building.evaluate(b=>b.click());
  await page.waitForFunction(()=>window.nomosMap.renderer.state.buildingOverlay);
  const count=await page.locator('canvas').count();
  await page.evaluate(()=>{
   const map=window.nomosMap,rad=Math.PI/180,r=6378137;
   map.setView({projection:'flat',camera:{x:13.405*rad*r,y:Math.asinh(Math.tan(52.52*rad))*r,scale:90},
     layers:{economy:true,population:true,building:true}});
  });
  await page.waitForFunction(()=>{
   const d=window.nomosMap.renderer.gpu.demographics;
   return d.sample('population',13.405,52.52)?.seconds===3&&d.sample('building',13.405,52.52)?.seconds===3.2958984375;
  });
  assert.equal(await page.evaluate(()=>window.nomosMap.renderer.gpu.gl.getError()),0);
  assert.equal(await page.locator('canvas').count(),count);
  // sample() exposes the display resolution immediately and starts the raw point probe asynchronously.
  for(const field of ['building','population']){
   const isOriginal=p=>p.startsWith('/_engine/fields/'+field+'/detail/')&&p.endsWith('.f32.gz');
   if(![...resources].some(isOriginal)){
    await page.waitForRequest(request=>isOriginal(new URL(request.url()).pathname),{timeout:15000});
   }
   assert.ok([...resources].some(isOriginal),field+' original tile');
  }
  assert.ok(!resources.has('/api/map/grid'));
  page.off('request',watch);
  await building.evaluate(b=>b.click());
  await page.waitForFunction(()=>!window.nomosMap.renderer.state.buildingOverlay);
  t.diagnostic('DATA-065 population and building share the terrain renderer and native detail path');
 }
 // NOMOS-STUDIO-PHOTO-074. Exercise a whole landlocked enclave in the real editor.
 const photo=await browser.newPage({viewport:{width:1360,height:826}});
 photo.on('pageerror',e=>errors.push(e.message));
 await photo.goto(host.url+'/?mode=country-photo',{waitUntil:'domcontentloaded'});
 await photo.locator('[data-photo-new]:enabled').click();
 await photo.locator('[data-photo-name]').fill('框选校验');
 await photo.locator('[data-photo-create]').click();
 await photo.locator('[data-photo-merge=regions]').click();
 await photo.evaluate(()=>{
  const x=12.45*Math.PI/180*6378137,y=6378137*Math.asinh(Math.tan(43.94*Math.PI/180));
  window.nomosMap.setView({projection:'flat',camera:{x,y,scale:75}});
 });
 const undo=photo.locator('[data-photo-undo]');
 for(const cancel of [true,false]){
  await photo.mouse.move(853,566);
  await photo.mouse.down({button:'right'});
  await photo.mouse.move(507,260,{steps:3});
  await photo.locator('.photo-selection-box').waitFor();
  if(cancel)await photo.keyboard.press('Escape');
  await photo.mouse.up({button:'right'});
  if(cancel)assert.ok(await undo.isDisabled());
 }
 await photo.locator('[data-photo-undo]:enabled').waitFor();
 assert.match(await photo.locator('[data-photo-status]').innerText(),/陆地区域并入/);
 assert.ok(await photo.evaluate(()=>{
  const {camera,state}=window.nomosMap.renderer;
  return state.countryPaintMap.ownerAt(camera.x,camera.y,'SMR').startsWith('photo-');
 }));
 if(cache){
  const cached=photo.locator('[data-photo-saved]');
  await cached.locator('option').filter({hasText:'1 次'}).waitFor({state:'attached'});
  await photo.locator('[data-photo-save]').click();
  await cached.locator('option').filter({hasText:'副本'}).waitFor({state:'attached'});
  const copy=await cached.inputValue();
  await undo.click();
  await cached.locator('option').filter({hasText:'0 次'}).waitFor({state:'attached'});
  await cached.selectOption(copy);
  await photo.locator('[data-photo-restore]').click();
  await photo.locator('[data-photo-undo]:enabled').waitFor();
  assert.ok(await photo.evaluate(()=>{
   const {camera,state}=window.nomosMap.renderer;
   return state.countryPaintMap.ownerAt(camera.x,camera.y,'SMR').startsWith('photo-');
  }));
  t.diagnostic('PHOTO-075 F drive autosave, independent copy and restore passed');
  const far=[];
  const watch=req=>{
   const url=new URL(req.url());
   if(url.pathname==='/_engine/vectors/window'&&url.searchParams.get('kind')==='regions'&&!url.searchParams.has('closureLevel'))far.push(url.searchParams);
  };
  photo.on('request',watch);
  await photo.evaluate(async()=>{
   const map=window.nomosMap;
   map.setView({camera:{...map.getView().camera,scale:6000},layers:{borders:true,regionFill:true}});
   await map.renderer.refresh(true);
  });
  photo.off('request',watch);
  // BORDER-008 retains the edited perimeter at every overview scale.
  const overview=far.filter(q=>Number(q.get('scale'))>=2400);
  assert.ok(overview.some(q=>q.has('editWest')||q.has('editCells')));
  assert.ok(overview.every(q=>!(q.has('editWest')&&q.has('editCells'))));
  t.diagnostic('BORDER-008 settled overview retains the restored edit perimeter');
 }
 await undo.click();
 assert.ok(await undo.isDisabled());
 assert.ok(await photo.evaluate(()=>!window.nomosMap.renderer.state.countryPaintMap));
 await photo.close();
 t.diagnostic('PHOTO-074 land box, Esc and batch undo passed');
 const last=await get('/health');
 assert.equal(last.pid,first.pid);
 assert.equal(last.instance,first.instance);
 assert.deepEqual(last.pendingModules,[]);
 assert.deepEqual(errors,[]);
 t.diagnostic('workbench failure recovery and repeated swaps retained map identity and host PID '+last.pid);
});
