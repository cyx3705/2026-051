import {scratchDirectory} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';
import {serverEntry,modeDir} from './core-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import {launchChromium} from '../../../b-code-共享组件/media/host/chromium.mjs';

const ROOT = resolve(import.meta.dirname, '../..');


async function freePort() {
  const srv = createServer();
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const { port } = srv.address();
  await new Promise(r => srv.close(r));
  return port;
}

async function checkBattleSwitching(page,core){
 const errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',r=>{if(/regions\/snapshot|frontline-fractal|frontline-solver/.test(r.url()))requests.push(r.url());});
 await page.goto(core+'/');
 const toggle=page.getByRole('button',{name:'对战模式',exact:true});
 await toggle.waitFor();
 await page.evaluate(async()=>{
  window.nomosMap.setView({camera:{x:2710000,y:5770000,scale:850},layers:{regionFill:true},displayQuality:1.5});
  await window.nomosMap.renderer.countries();
  // Interactive layers are composed from GPU planes. Their DOM canvases
  // describe the stacking order but no longer contain the individual passes.
  window.readBattlePlane=(plane,x,y,w=1,h=1)=>{
   const gl=window.nomosMap.renderer.gpu.gl;
   const previous=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
   const unit=gl.getParameter(gl.ACTIVE_TEXTURE);
   const texture=gl.getParameter(gl.TEXTURE_BINDING_2D);
   const fb=gl.createFramebuffer();
   if(!fb)throw Error('Cannot create battle test framebuffer');
   try{
    plane.bind(gl,unit-gl.TEXTURE0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,gl.getParameter(gl.TEXTURE_BINDING_2D),0);
    if(gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Unreadable battle test plane');
    const pixels=new Uint8Array(w*h*4);
    gl.readPixels(x,plane.origin==='bottom-left'?plane.height-y-h:y,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    return pixels;
   }finally{
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previous);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.deleteFramebuffer(fb);
   }
  };
 });
 const view=()=>page.evaluate(()=>window.nomosMap.getView());
 const original=await view();
 const reliefMode=()=>page.locator('#reliefMap').evaluate(c=>getComputedStyle(c).mixBlendMode);
 const originalRelief=await reliefMode();
 const enter=async()=>{
  await toggle.click();
  await page.waitForFunction(()=>!!window.nomosMode&&!window.nomos.combatLayer.modePreparing);
 };
 const exit=async()=>{
  await toggle.click();
  await page.waitForFunction(()=>!window.nomosMode&&!window.nomos);
  assert.equal(await page.locator('.diplomacy-menu,#battleControls,.battle-arrow-palette').count(),0);
 };
 requests.length=0;
 for(let cycle=0;cycle<10;cycle++){
  await enter();
  assert.deepEqual(await view(),original);
  assert.deepEqual(await page.evaluate(()=>[
   window.nomos.state.combatVisible,!!window.nomos.combatLayer.countryGPU,!!window.nomos.frontline.gpu,
   document.querySelectorAll('.diplomacy-menu').length,
   document.querySelectorAll('canvas[data-map-layer="territories"]').length
  ]),[true,false,false,2,1]);
  if(!cycle){
   for(const [width,height] of [[1642,1219],[1920,1080],[1024,700],[390,690]]){
    await page.setViewportSize({width,height});
    for(const tab of await page.getByRole('tab').and(page.locator('.combat-tabs button')).all()){
     await tab.click();
     const overflows=await page.evaluate(()=>[...document.querySelectorAll('#operatorDock,#modeDock,.combat-controls,.combat-page,.battle-tool-group,.combat-tabs')]
       .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className));
     assert.deepEqual(overflows,[],width+'px '+await tab.innerText());
    }
   }
   await page.setViewportSize({width:1260,height:920});
   await page.locator('#combat-tab-1').click();
   await page.locator('#liveLink').click();
   await page.waitForFunction(()=>document.getElementById('clock').textContent==='等待开局',null,{timeout:5000});
   await page.locator('#liveLink').click();
   await page.locator('#combat-tab-3').click();
   await page.waitForFunction(()=>window.nomos.state.width===1260);
   // Read the country pass itself so terrain streaming, city labels and
   // hover tooltips cannot hide a whole-atlas change at the first pick.
   const atlas=()=>page.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const layer=document.querySelector('#viewport canvas[data-map-layer="territories"]');
    const {planes:{polity},state}=window.nomosMap.renderer;
    const pixel=(lon,lat)=>{
     const [x,y]=window.nomosMap.project([6378137*lon*Math.PI/180,6378137*Math.asinh(Math.tan(lat*Math.PI/180))]);
     return [...window.readBattlePlane(polity,Math.floor(x*polity.width/state.width),Math.floor(y*polity.height/state.height))];
    };
    return {blend:getComputedStyle(layer).mixBlendMode,neutral:pixel(20.55,44.6),picked:pixel(24.5,46.1)};
   });
   const originalAtlas=await atlas();
   assert.equal(originalAtlas.blend,'color');
   assert.ok(originalAtlas.neutral[3]>0&&originalAtlas.picked[3]>0);
   const checkSelection=async()=>{
    const current=await atlas();
    assert.equal(current.blend,originalAtlas.blend);
    assert.deepEqual(current.neutral,originalAtlas.neutral,'Serbia retains its original pigment and opacity before declaration');
    assert.notDeepEqual(current.picked,originalAtlas.picked);
    const [r,g,b,a]=current.picked;
    assert.ok(a>0&&r>g&&r>b,'Romania remains visibly red through coalition edits');
   };
   const pick=async(lon,lat,label)=>{
    const [x,y]=await page.evaluate(([lon,lat])=>window.nomosMap.project([6378137*lon*Math.PI/180,6378137*Math.asinh(Math.tan(lat*Math.PI/180))]),[lon,lat]);
    await page.mouse.click(x,y,{button:'right'});
    await page.getByRole('menuitem',{name:label}).click();
   };
   await pick(24.5,46.1,'加入红方联盟');
   await checkSelection();
   await pick(20.1,47.2,'加入蓝方联盟');
   await checkSelection();
   assert.deepEqual(await page.evaluate(()=>[window.nomos.combatLayer.redSelection,window.nomos.combatLayer.blueSelection]),[['Romania'],['Hungary']]);
   await pick(20.1,47.2,'移出联盟');
   await checkSelection();
   assert.equal(await page.evaluate(()=>window.nomos.combatLayer.coalitionReady),false);
  }
  await exit();
 }
 assert.deepEqual(requests,[]);
 // Delay only the host API result. A late completion must never reactivate a closed mode.
 await page.evaluate(()=>{
  const renderer=window.nomosMap.renderer;
  const countries=renderer.countries;
  renderer.countries=()=>new Promise(resolve=>{window.finishCountryLoad=()=>{renderer.countries=countries;resolve(countries());};});
 });
 await toggle.click();
 await page.waitForFunction(()=>window.nomosMode&&window.nomos.combatLayer.modePreparing);
 await exit();
 await page.evaluate(()=>window.finishCountryLoad());
 await page.evaluate(()=>{
  const renderer=window.nomosMap.renderer;
  const original=renderer.countries;
  renderer.countries=async()=>{renderer.countries=original;throw Error('test unavailable');};
 });
 await enter();
 await page.locator('#battleRetry').click();
 await page.waitForFunction(()=>window.nomos.state.combatVisible);
 await checkActiveBattle(page);
 assert.deepEqual(requests.filter(url=>url.includes('regions/snapshot')),[],'reuse the current map mesh at declaration');
 await exit();
 assert.equal(await page.locator('#viewport [data-map-layer="overlay"]').count(),0);
 // Core owns the relief blend mode even when the layer is not visible.
 assert.equal(await reliefMode(),originalRelief);
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#polityNames')).display!=='none');
 assert.deepEqual(errors,[]);
}

async function checkActiveBattle(page){
 const button=name=>page.getByRole('button',{name,exact:true});
 await page.locator('#combat-tab-3').click();
 await page.evaluate(()=>{
  const layer=window.nomos.combatLayer;
  layer.redSelection=['Germany'];layer.blueSelection=['Czechia'];layer.update();
 });
 await button('开战').click();
 await page.waitForFunction(()=>!window.nomos.combatLayer.busy&&(window.nomos.combatLayer.active||window.nomos.combatLayer.error));
 assert.equal(await page.evaluate(()=>window.nomos.combatLayer.error),'');
 await page.evaluate(()=>window.nomos.frontline.pause());
 const overlay=page.locator('#viewport canvas[data-map-layer="overlay"]');
 await overlay.waitFor({state:'visible'});
 const shading=await page.evaluate(()=>{
  const {frontline:f,camera,state,combatLayer}=window.nomos;
  const mesh=window.nomosMap.renderer.packedCountries;
  const shared=!!mesh&&combatLayer.data===mesh.data&&mesh.binBuffer?.byteLength>0;
  const source=document.createElement('canvas'),out=document.createElement('canvas');
  const width=384,height=256;
  source.width=out.width=width;source.height=out.height=height;
  const light=source.getContext('2d'),ctx=out.getContext('2d',{willReadFrequently:true});
  const draw=level=>{
   light.fillStyle='rgb('+[level,level,level].join(',')+')';light.fillRect(0,0,width,height);
   ctx.clearRect(0,0,width,height);
   f.drawControlView(ctx,camera,width,height,null,{...state,projection:'flat',width,height,
    terrainFrame:{canvas:source,revision:level,width,height}});
   return ctx.getImageData(0,0,width,height).data;
  };
  const dark=draw(90),mid=draw(140),bright=draw(175);
  const mode=f.layer;
  try{
   f.layer='mobility';const movement=draw(140);
   f.layer='temperature';
   const gain=f.temperature,minimum=f.temperatureMin;
   let heat;
   try{
    f.temperature=f.temperatureMin=1;heat=draw(140);
    f.temperature=f.temperatureMin=0;const zero=draw(140);
    if(!heat.some((v,i)=>v!==zero[i]))throw Error('Temperature gain did not change the overlay');
   }finally{f.temperature=gain;f.temperatureMin=minimum;}
   if(f.modelData.trafficRevision&&!f.modelData.trafficWeight?.some(v=>v>0))
    throw Error('Missing road weights in the battle grid');
   if(!f.modelData.ambient?.length||!f.colors.heatUntil?.length||!movement.some((v,i)=>v!==heat[i]))
    throw Error('Missing or identical battle field overlays');
  }finally{f.layer=mode;}
  let shaded=0,matched=0,red=0,blue=0;
  const luma=(p,i)=>.30*p[i]+.59*p[i+1]+.11*p[i+2];
  for(let i=0;i<dark.length;i+=4){
   if(Math.abs(dark[i+3]-209)>1||mid[i+3]!==dark[i+3]||bright[i+3]!==dark[i+3])continue;
   if(Math.abs(dark[i]-dark[i+2])<25)continue;
   shaded++;
   const y=luma(mid,i);
   if(y-luma(dark,i)>12&&luma(bright,i)-y>12)matched++;
   const isBlue=mid[i+2]>mid[i];
   const pigment=f.scene.controlStyle.colors[isBlue?4:1];
   if(pigment.every((value,c)=>Math.abs(value-mid[i+c])<=3)){
    if(isBlue)blue++;else red++;
   }
  }
  return {shared,opacity:f.scene.controlStyle.opacity,shaded,matched,red,blue};
 });
 assert.equal(shading.shared,true);
 assert.equal(shading.opacity,.82);
 assert.ok(shading.shaded>100,'terrain retains faction pigment and alpha');
 // Front lines and the domain outline intentionally carry their own ink.
 assert.ok(shading.matched>shading.shaded*.8,JSON.stringify(shading));
 assert.ok(shading.red>0&&shading.blue>0,'midtone matches both original faction pigments '+JSON.stringify(shading));
 const stack=await page.evaluate(()=>{
  const host=document.querySelector('#map').parentElement;
  const layers=[...document.querySelectorAll('#viewport canvas')].filter(c=>getComputedStyle(c).display!=='none');
  return {sameParent:layers.every(c=>c.parentElement===host),
   order:layers.map(c=>c.dataset.mapLayer).filter(k=>['terrain','territories','overlay','lines','cities'].includes(k)),
   relief:getComputedStyle(document.querySelector('#reliefMap')).mixBlendMode,
   aboveControl:!!(window.nomos.frontline.gpu.canvas.compareDocumentPosition(document.querySelector('#reliefMap'))&Node.DOCUMENT_POSITION_FOLLOWING)};
 });
 assert.equal(await page.locator('#polityNames').isVisible(),true);
 assert.equal(await page.locator('#viewport canvas[data-map-layer="territories"]:visible').evaluate(c=>getComputedStyle(c).mixBlendMode),'color');
 assert.deepEqual(stack,{sameParent:true,order:['terrain','territories','overlay','lines','cities'],relief:'hard-light',aboveControl:true});
 // Germany and Czechia are active. The French/Belgian border must retain the
 // national stroke even when Belgium and France have similar fill colors.
 await page.evaluate(async()=>{
  const map=window.nomosMap;
  map.setView({camera:{x:379000,y:6523000,scale:1050},layers:{borders:true,regionFill:true}});
  await map.renderer.refresh();
 });
 await page.waitForFunction(()=>{
  const mask=window.nomosMap.renderer.planes.boundary;
  if(!mask)return false;
  // National ink stores coverage in both blue and alpha (premultiplied).
  const pixels=window.readBattlePlane(mask,Math.floor(mask.width/2)-120,Math.floor(mask.height/2)-120,240,240);
  let international=0,admin=0;
  for(let i=0;i<pixels.length;i+=4){
   if(pixels[i+3]<64)continue;
   if(pixels[i+2]*255>128*pixels[i+3])international++;
   else admin++;
  }
  return international>100&&admin>100;
 },null,{polling:250,timeout:45000});
 const draft=page.locator('.arbitration');
 const arbitrationResponse=action=>page.waitForResponse(r=>{
   if(new URL(r.url()).pathname!=='/mcp'||r.request().method()!=='POST')return false;
   const p=r.request().postDataJSON().params;
   return p?.name==='nomos_battle'&&p.arguments.action==='call'&&p.arguments.operation==='nomos_arbitration'&&p.arguments.arguments.action===action;
 });
 const begin=async()=>{
  const response=arbitrationResponse('begin');
  await button('停战仲裁').click();
  const rpc=await (await response).json();
  assert.ok(rpc.result&&!rpc.result.isError,JSON.stringify(rpc.error??rpc.result?.content?.[0]?.text));
  assert.equal(JSON.parse(rpc.result.content[0].text).phase,'draft');
  await draft.waitFor({state:'visible'});
  await overlay.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.nomos.frontline.frozen),true);
 };
 await begin();
 const cancelled=arbitrationResponse('cancel');
 await button('取消仲裁').click();
 assert.equal(JSON.parse((await (await cancelled).json()).result.content[0].text).phase,'cancelled');
 await overlay.waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>window.nomos.frontline.frozen),false);
 await begin();
 const confirmed=arbitrationResponse('confirm');
 await button('确认国界').click();
 assert.equal(JSON.parse((await (await confirmed).json()).result.content[0].text).phase,'confirmed');
 await page.waitForFunction(()=>!!window.nomos.frontline.scene.settlement);
 await draft.waitFor({state:'hidden'});
 assert.equal(await overlay.isVisible(),false);
}

async function startTestService(t){
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const runtimeDir = await mkdtemp(resolve(scratchDirectory(), 'nomos-battle-e2e-'));

  const proc = spawn(process.execPath, [serverEntry], {
    cwd: ROOT,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NOMOS_PORT: String(port),
      NOMOS_MODES:modeDir,NOMOS_RUNTIME_DIR: runtimeDir,
    },
  });

  let stderr = '';
  proc.stderr.on('data', chunk => { stderr += chunk.toString(); });
  t.after(async () => {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    await rm(runtimeDir, { recursive: true, force: true, maxRetries: 5 });
  });

  let health;
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) assert.fail(`Server exited early (${proc.exitCode}): ${stderr}`);
    const r = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (r?.ok) { health = await r.json(); break; }
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(health, `Host did not become healthy: ${stderr}`);
  assert.equal(health.engine, 'Nomos Core');
  assert.ok(health.instance);
  assert.ok(health.computePool);
  assert.deepEqual(health.moduleErrors,[]);
  assert.deepEqual(health.modes,['battle']);
  assert.ok(health.modules.includes('battle'));

  return {proc,health,baseUrl,runtimeDir};
}

test('NOMOS-HOST-PUBLISH-001 only Core exposes video publishing',async t=>{
  const {baseUrl,runtimeDir}=await startTestService(t);
  const core=baseUrl;
  const names=async origin=>{
    const res=await fetch(origin+'/mcp',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})});
    return (await res.json()).result.tools.map(t=>t.name);
  };
  assert.equal((await fetch(baseUrl+'/modes/battle/api/bilibili/status')).status,404);
  assert.equal((await fetch(baseUrl+'/modes/battle/api/tasks/bilibili',{method:'POST',body:'{}'})).status,405);
  assert.ok(!(await names(baseUrl+'/modes/battle/api')).some(name=>name.includes('bilibili')));
  const tools=await names(core);
  assert.equal(tools.filter(name=>name==='nomos_publish_bilibili').length,1);
  assert.ok(tools.includes('nomos_compile_video'));
  assert.equal((await fetch(core+'/host/publish/bilibili/status')).status,200);
});

test('NomosBattle host e2e: base runtime, battle solvers, engine routes, and MCP', { timeout: 160000 }, async t => {
  const {baseUrl,runtimeDir,proc,health}=await startTestService(t);
  // Legacy viewer routes delegate to the shared Core field generator.
  const landscapeRes = await fetch(`${baseUrl}/modes/battle/api/frontline-landscape`);
  assert.equal(landscapeRes.status, 200);
  const landscapeBuf = new Uint8Array(await landscapeRes.arrayBuffer());
  assert.equal(landscapeBuf.byteLength, 128 * 64);
  assert.ok(landscapeBuf.some(Boolean));
  const atlas = await fetch(baseUrl + '/_engine/fields/frontline/landscape');
  assert.equal(atlas.status, 200);
  assert.deepEqual(landscapeBuf, new Uint8Array(await atlas.arrayBuffer()));

  const gridRes = await fetch(`${baseUrl}/modes/battle/api/compute-frontline-field?x0=500000&y0=5800000&x1=1500000&y1=6800000&width=32&height=32`);
  assert.equal(gridRes.status, 200);
  const gridBuf = await gridRes.arrayBuffer();
  assert.equal(gridBuf.byteLength, 32 * 32 * 4);
  const gridFloats = new Float32Array(gridBuf);
  assert.ok(gridFloats.every(Number.isFinite));
  const field = await fetch(baseUrl + '/_engine/fields/frontline/grid' + new URL(gridRes.url).search);
  assert.equal(field.status, 200);
  assert.deepEqual(new Uint8Array(gridBuf), new Uint8Array(await field.arrayBuffer()));

  // Core engine routes used by Battle
  const codesRes = await fetch(`${baseUrl}/_engine/regions/codes`);
  assert.equal(codesRes.status, 200);
  const codesJson = await codesRes.json();
  assert.ok(codesJson.countryCodes && typeof codesJson.countryCodes === 'object' && Object.keys(codesJson.countryCodes).length > 50);

  for(const path of ['/country-photo','/historical-events','/main.js']){
    assert.equal((await fetch(baseUrl+path)).status,404,path);
  }
  const core=baseUrl;
  assert.equal((await fetch(core+'/modes/battle/battle.js')).status,200);

  const fpRes = await fetch(`${baseUrl}/_engine/regions/footprint/DEU`);
  assert.equal(fpRes.status, 200);
  const fpJson = await fpRes.json();
  assert.ok(fpJson);

  const polyRes = await fetch(`${baseUrl}/_engine/regions/polygons/DEU/1`);
  assert.equal(polyRes.status, 200);
  const polyJson = await polyRes.json();
  assert.ok(Array.isArray(polyJson.features) && polyJson.features.length > 0);

  for (const path of ['/combat-country-codes', '/administrative-footprint/DEU', '/region-polygons/DEU/1', '/frontline-trajectory', '/frontline-demo', '/frontline.html', '/frontline-page.js', '/frontline-terrain.png']) {
    const response = await fetch(baseUrl + path);
    assert.equal(response.status, 404, path);
  }

  const catalogRes = await fetch(`${baseUrl}/api/map/catalog`);
  assert.equal(catalogRes.status, 200);
  const catalog = await catalogRes.json();
  assert.equal(catalog.fields.height, true);
  assert.equal(catalog.fields.water, true);
  const layers=await (await fetch(baseUrl+'/api/map/layers')).json();
  assert.equal(layers.layers.find(l=>l.id==='polities')?.aggregation,'cellCentre');
  assert.equal(layers.layers.find(l=>l.id==='regions')?.aggregation,'length');
  const grid=await fetch(baseUrl+'/api/map/grid?layers=regions,polities&level=0&x=17500&y=4000&width=1&height=1&year=2000');
  assert.equal(grid.status,200);
  const bytes=Buffer.from(await grid.arrayBuffer());
  const header=JSON.parse(bytes.toString('utf8',4,4+bytes.readUInt32LE()));
  assert.deepEqual(header.bands.map(b=>b.id),['regions','polities']);

  const cities2000Res = await fetch(`${baseUrl}/_engine/cities/history?year=2000`);
  assert.equal(cities2000Res.status, 200);
  const cities2000 = await cities2000Res.json();
  assert.equal(cities2000.year, 2000);
  assert.ok(cities2000.cities.some(city => city.name === 'Thessaloniki'));
  assert.ok(cities2000.cities.some(city => city.name === 'Tokyo' && Number.isFinite(city.x) && Number.isFinite(city.y)));
  for (const path of ['/_engine/cities/europe', '/_engine/cities/global']) {
    assert.equal((await fetch(baseUrl + path)).status, 404, path);
  }

  const browser = await launchChromium({channel:'chromium'});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(100000);
    page.on('pageerror',error=>console.error(error.message));
    const mapCatalog=page.waitForResponse(response=>response.url()===core+'/_engine/cities/history?year=2000'&&response.ok());
    await page.goto(core+'/?mode=battle');
    await page.waitForFunction(()=>!!window.nomosMode);
    assert.equal(await page.evaluate(()=>!!window.nomosRender&&!!window.nomosMap),true);
    await page.evaluate(()=>window.nomosMap.setView({layers:{cities:true}}));
    const mapCities = await (await mapCatalog).json();
    await page.waitForFunction(()=>window.nomos.state.combatVisible);
    await checkBattleSwitching(page,core);

    const lookupBundle = await build({
      stdin: {
        resolveDir: ROOT,
        contents: `
          export { loadStaticBattleAssets } from './video/viewer/battle-compiler-runtime.ts';
          export { resolveTargetCity } from './video/viewer/battle-orders.ts';
        `,
      },
      bundle: true, format: 'esm', platform: 'node', packages: 'external', write: false,
    });
    const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(lookupBundle.outputFiles[0].contents).toString('base64');
    const { loadStaticBattleAssets, resolveTargetCity } = await import(moduleUrl);
    const directorAssets = await loadStaticBattleAssets((path, options) => fetch(baseUrl + path, options));
    const picked = mapCities.cities.find(city => city.name === 'Thessaloniki');
    const resolved = resolveTargetCity(picked.name, directorAssets.cities);
    assert.deepEqual([resolved.name, resolved.x, resolved.y], [picked.name, picked.x, picked.y]);
  } finally {
    await browser.close();
  }

  const fieldCatRes = await fetch(`${baseUrl}/_engine/fields/catalog`);
  assert.equal(fieldCatRes.status, 200);

  const transportRes = await fetch(`${baseUrl}/_engine/transport/latest.json`);
  assert.equal(transportRes.status, 200);

  // Battle HTTP & worker routing
  const solverRes = await fetch(`${baseUrl}/modes/battle/api/frontline-solver.js`, { redirect: 'manual' });
  assert.equal(solverRes.status, 307);

  const liveRes = await fetch(core+'/modes/battle/api/live/state');
  const events=await fetch(core+'/modes/battle/api/live/events?view=entry',{signal:AbortSignal.timeout(5000)});
  assert.match(events.headers.get('content-type'),/^text\/event-stream/);
  const stream=events.body.getReader();
  try{
    const decoder=new TextDecoder();
    let event='';
    while(!event.includes('\n\n')){
      const chunk=await stream.read();
      assert.ok(!chunk.done);
      event+=decoder.decode(chunk.value,{stream:true});
    }
    assert.match(event,/^data: /);
    assert.equal(JSON.parse(event.split('\n')[0].slice(6)).phase,'empty');
  }finally{await stream.cancel();}
  assert.equal(liveRes.status, 200);

  // Static pages & workflow endpoints
  for (const path of ['/tasks', '/viewer-settings', '/frontline-fractal']) {
    const r = await fetch(baseUrl+'/modes/battle/api'+path);
    assert.equal(r.status, 200, `${path} failed`);
  }

  // MCP JSON-RPC initialize & tools/list
  const initRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  });
  assert.equal(initRes.status, 200);

  const listRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  const toolNames = new Set((listJson.result?.tools ?? []).map(t => t.name));
  for (const required of ['nomos_battle', 'nomos_compile_video', 'nomos_generate_cover', 'nomos_system_status']) {
    assert.ok(toolNames.has(required), `Missing MCP tool ${required}`);
  }

  // Both RPC routes and the old DTO adapter must see exactly the same draft.
  const operation=async(operation,args,path='/mcp')=>{
    const response=await fetch(core+path,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'nomos_battle',
        arguments:{action:'call',operation,arguments:args}}})});
    const {result}=await response.json();
    assert.ok(!result.isError,result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const {session,revision}=await operation('nomos_arbitration',{
    action:'begin',time:0,pair:['x','y'],baseBorders:{x:[],y:[]},script:{meta:{}},statusQuoOnly:true
  });
  const old=await fetch(core+'/modes/battle/api/arbitration',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'status',session,since:revision})});
  assert.deepEqual(await old.json(),{revision});
  const closed=await operation('nomos_arbitration',{action:'cancel',session,revision},'/modes/battle/api/mcp');
  assert.equal(closed.phase,'cancelled');
  const square=x=>[[[[x,0],[x+1000,0],[x+1000,1000],[x,1000],[x,0]]]];
  const geometry=await operation('nomos_political_event',{
    action:'direct_annex',from:'x',to:'y',baseBorders:{x:square(0),y:square(1000)}
  });
  assert.deepEqual(geometry.annex,{from:'x',to:'y'});
  assert.deepEqual(geometry.countryBorders.x,[]);
  assert.deepEqual(geometry.countryBorders.y,[...square(0),...square(1000)]);

  // NOMOS-BATTLE-EPOCH-001: assign itself lands on the transition endpoint.
  // Check the published grid before another seek can hide a stale peace frame.
  await operation('nomos_start_battle',{scenario:'peacetime',daylight:false});
  const war=await operation('nomos_switch_faction',{
    action:'assign',red:['Poland'],blue:['XKG'],declaration:'blue',mapMarker:false
  });
  const end=war.t+war.dur;
  const state=await (await fetch(core+'/modes/battle/api/live/state')).json();
  assert.equal(state.time,end);
  const map=await (await fetch(core+'/modes/battle/api/live/map')).json();
  assert.ok(map.field.colors.frontBounds);
  const atWar=await operation('nomos_step_or_seek',{seekTo:end});
  assert.ok(atWar.shares.red>0&&atWar.shares.blue>0);
  assert.ok(atWar.red.some(c=>c.city==='Olsztyn'));
  assert.ok(atWar.blue.some(c=>c.city==='Kaliningrad'));
  const next=await operation('nomos_step_or_seek',{seekTo:end+0.5});
  assert.equal(next.t,end+0.5);
  assert.ok(next.shares.red>0&&next.shares.blue>0);

  // Clean shutdown via /host/stop
  const exited = once(proc, 'exit');
  const stopRes = await fetch(`${baseUrl}/host/stop`, {
    method: 'POST',
    headers: { 'X-Nomos-Instance': health.instance },
  });
  assert.equal(stopRes.status, 200);
  const [code] = await exited;
  assert.equal(code, 0);
});
