// Run after building 052. Exercise its production worker, host, WebGL shaders and installed field packs.
import {scratchDirectory} from '../../../2026-052-NomosCore/b-缓存库/index.mjs';
import {build} from 'esbuild'
import {launchChromium} from '../../b-code-共享组件/media/host/chromium.mjs';
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {mkdtemp,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'

const root=resolve(import.meta.dirname,'../../../2026-052-NomosCore')
const {ensureHostHandle}=createRequire(resolve(root,'package.json'))('@nomos/core/host-client')
const src=resolve(root,'b-code-图引擎/src')
const bundle=await build({stdin:{contents:"export {NomosGPU} from './gpu.ts';export {GlobeCamera,lonLatToMercator} from './globe.ts'",resolveDir:src,loader:'ts'},tsconfig:resolve(src,'../tsconfig.json'),
  bundle:true,format:'iife',globalName:'engine',write:false})
const runtimeDir=await mkdtemp(resolve(scratchDirectory(),'nomos-ethnicity-'))
let host,browser
try{
  host=await ensureHostHandle('http://127.0.0.1:0',{root,runtimeDir})
  browser=await launchChromium({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer','--force_high_performance_gpu']})
  const page=await browser.newPage()
  const errors=[],requests=[]
  page.on('request',r=>{if(r.url().includes('/ethnicity/'))requests.push(r.url())})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,300))})
  page.on('response',r=>{
    const url=new URL(r.url())
    if(!url.pathname.startsWith('/_engine/'))return
    if(!r.ok())errors.push([url.pathname,r.status()])
  })
  await page.route(host.url+'/test.html',r=>r.fulfill({body:'<!doctype html><canvas width="960" height="540"></canvas>',contentType:'text/html'}))
  await page.goto(host.url+'/test.html')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const report=await page.evaluate(async width=>{
    const canvas=document.querySelector('canvas')
    canvas.width=width;canvas.height=width*9/16
    const gpu=await engine.NomosGPU.create(canvas,false,{flat:true})
    const gl=gpu.gl,ext=gl.getExtension('WEBGL_debug_renderer_info')
    const renderer=gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    const state={width:canvas.width,height:canvas.height,projection:'flat',layer:'background',ethnicityOverlay:true,displayQuality:1,
      terrainFractal:false,phaseShift:0,heightOverlay:false,landscapeOverlay:true,economyOverlay:false}
    const camera={x:1492237,y:6894699,scale:500}
    const read=gl.readPixels.bind(gl)
    const copy=gl.copyTexSubImage3D.bind(gl)
    let readbacks=0,copies=0
    gl.copyTexSubImage3D=(...args)=>{if(args[0]===gl.TEXTURE_2D_ARRAY&&args[7]===258)copies++;return copy(...args)}
    gl.readPixels=(...args)=>{readbacks++;return read(...args)}
    const raf=()=>new Promise(r=>requestAnimationFrame(r))
    await gpu.loadGlobal()
    await gpu.loadTerrainViewport(camera,{...state,ethnicityOverlay:false})
    await gpu.ensureProgram(state,false)
    const start=performance.now()
    await gpu.demographics.prepare(state)
    await gpu.loadTerrainViewport(camera,state)
    gpu.draw(camera,state)
    gl.finish()
    const first=performance.now()-start
    const layer=gpu.demographics.ethnicity
    const tiles=()=>performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.rgba.gz'))
    const initial=tiles(),n=initial.length
    const coldBytes=performance.getEntriesByType('resource').filter(r=>r.name.includes('/ethnicity/')).reduce((s,t)=>s+t.encodedBodySize,0)
    const t0=performance.now()
    await gpu.loadTerrainViewport(camera,state)
    gpu.draw(camera,state)
    gl.finish()
    const repeat=performance.now()-t0,repeatTiles=tiles().length-n
    const intervals=[],pending=[]
    const count=gpu.draws
    state.zoomMotion=state.regionInteracting=true
    let prev=await raf()
    for(let i=1;i<=180;i++){
      const t=await raf()
      intervals.push(t-prev)
      prev=t
      camera.scale=500*Math.pow(50,1-Math.abs(1-i/90))
      pending.push(gpu.loadTerrainViewport(camera,state))
      gpu.draw(camera,state)
    }
    const drawn=gpu.draws-count
    await Promise.all(pending)
    state.zoomMotion=state.regionInteracting=false
    const elapsed=intervals.reduce((a,b)=>a+b)
    intervals.sort((a,b)=>a-b)
    // The harness reads final colors only after the timing loop.
    state.deterministicFields=true
    const sample=async(scale,enabled=true)=>{
      camera.scale=scale
      if(state.globe)state.globe.syncFromMercator(camera)
      await gpu.prepareFieldFrame(camera,state)
      gpu.draw(camera,{...state,ethnicityOverlay:enabled})
      const out=new Uint8Array(canvas.width*canvas.height*4)
      read(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,out)
      if(gl.getError()||gpu.error)throw Error(gpu.error||'WebGL error')
      return out
    }
    const delta=(a,b)=>{
      let sum=0,changed=0,jumps=0
      for(let i=0;i<a.length;i+=4){
        const d=Math.max(...[0,1,2].map(c=>Math.abs(a[i+c]-b[i+c])))
        sum+=d
        if(d)changed++
        if(d>12)jumps++
      }
      return {mean:4*sum/a.length,changed,jumps:4*jumps/a.length}
    }
    const crossings=[],colors={}
    for(const [name,lon,lat,scale,ppd] of [
      ['Berlin',13.4,52.5,500,8192/360],['Chicago',-87.7,41.8,120,128],
      ['Alaska',-149.9,61.2,300,32],['Hawaii',-157.85,21.3,100,128],['PR',-66,18.35,80,256]
    ]){
      Object.assign(camera,engine.lonLatToMercator(lon*Math.PI/180,lat*Math.PI/180))
      const on=await sample(scale)
      colors[name]=delta(on,await sample(scale,false)).changed
      const ids=layer.published.split(',').map(Number)
      if(!ids.some(i=>i<512)||ids.some(i=>i>=3072&&i<3584)!==(name!=='Berlin'))throw Error('Missing native page '+name)
      if(['Berlin','Chicago'].includes(name))for(const level of [1,2,3]){
        const threshold=40075016.686*2**level/(360*ppd)
        const pair=delta(await sample(threshold*.99999),await sample(threshold*1.00001))
        crossings.push({name,level,...pair})
      }
    }
    Object.assign(camera,engine.lonLatToMercator(Math.PI,60*Math.PI/180))
    await sample(1000)
    const seam=layer.published.split(',').map(Number).filter(i=>i<512).map(i=>i%32)
    const census=layer.published.split(',').map(Number).some(i=>i>=3072)
    state.globe=new engine.GlobeCamera()
    state.projection='globe'
    Object.assign(camera,engine.lonLatToMercator(13.4*Math.PI/180,52.5*Math.PI/180))
    await gpu.ensureProgram(state,false)
    colors.globe=delta(await sample(1000),await sample(1000,false)).changed
    const capacity=layer.capacity
    gpu.dispose()
    return {renderer,copies,first,repeat,initialTiles:n,coldBytes,tileBytes:initial.reduce((s,t)=>s+t.encodedBodySize,0),
      repeatTiles,drawn,fps:180000/elapsed,median:intervals[90],p95:intervals[171],readbacks,
      crossings,colors,dateLine:census&&seam.includes(0)&&seam.includes(31),capacity}
  },Number(process.env.NOMOS_ZOOM_WIDTH||960))
  console.log(JSON.stringify({...report,requests:requests.length,errors},null,2))
  assert.doesNotMatch(report.renderer,/SwiftShader|llvmpipe|software/i)
  assert.ok(report.initialTiles>0&&report.initialTiles<32)
  assert.equal(report.drawn,180)
  assert.equal(report.readbacks,0)
  assert.equal(report.repeatTiles,0)
  if(report.capacity>64)assert.ok(report.copies>0)
  assert.ok(report.dateLine)
  assert.ok(report.crossings.every(c=>c.mean<1&&c.jumps<.01))
  assert.ok(Object.values(report.colors).every(n=>n>100))
  assert.ok(requests.every(url=>url.includes('/ethnicity/display/')))
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await host?.close()
  await rm(runtimeDir,{recursive:true,force:true})
}
