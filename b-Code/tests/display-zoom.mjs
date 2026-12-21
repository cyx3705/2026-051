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
const bundle=await build({entryPoints:[resolve(src,'gpu.ts')],tsconfig:resolve(src,'../tsconfig.json'),
  bundle:true,format:'iife',globalName:'engine',write:false})
const runtimeDir=await mkdtemp(resolve(scratchDirectory(),'nomos-zoom-'))
let host,browser
try{
  host=await ensureHostHandle('http://127.0.0.1:0',{root,runtimeDir})
  browser=await launchChromium({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer','--force_high_performance_gpu']})
  const page=await browser.newPage()
  const errors=[],windows=[],tiles=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,300))})
  page.on('response',r=>{
    const url=new URL(r.url())
    if(!url.pathname.startsWith('/_engine/'))return
    if(!r.ok())errors.push([url.pathname,r.status()])
    if(url.pathname.endsWith('/fields/window'))windows.push(Object.fromEntries(url.searchParams))
    if(url.pathname.includes('/detail/'))tiles.push(url.pathname)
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
    const state={width:canvas.width,height:canvas.height,projection:'flat',layer:'landscape',displayQuality:1,
      terrainFractal:false,phaseShift:0,heightOverlay:false,landscapeOverlay:true,economyOverlay:false}
    const camera={x:1492237,y:6894699,scale:26000}
    const fields=gpu.globalFields
    const read=gl.readPixels.bind(gl)
    let readbacks=0
    gl.readPixels=(...args)=>{readbacks++;return read(...args)}
    const raf=()=>new Promise(r=>requestAnimationFrame(r))
    await gpu.loadGlobal()
    const actual=async scale=>{
      camera.scale=scale
      await gpu.loadTerrainViewport(camera,state)
      gpu.draw(camera,state)
      if(gl.getError()||gpu.error)throw Error(gpu.error||'WebGL error')
    }
    await actual(26000)
    for(let i=0;i<10;i++){await raf();gpu.draw(camera,state)}
    const intervals=[],submits=[],levels=new Set(),loaded=new Set(),pending=[]
    const count=gpu.draws
    state.regionInteracting=state.zoomMotion=true
    let prev=await raf()
    for(let i=1;i<=300;i++){
      const t=await raf()
      intervals.push(t-prev)
      prev=t
      camera.scale=26000*Math.pow(240/26000,1-Math.abs(1-i/150))
      pending.push(gpu.loadTerrainViewport(camera,state))
      gpu.draw(camera,state)
      levels.add(Math.floor(fields.lastPlan.lod))
      for(const win of fields.slots)if(win)loaded.add(win.level)
      submits.push(gpu.lastSubmitMs)
    }
    const drawn=gpu.draws-count
    await Promise.all(pending)
    state.regionInteracting=state.zoomMotion=false
    if(gl.getError()||gpu.error||fields.retry.size)throw Error('Interactive field rendering failed')
    const stats=a=>{
      const sorted=a.slice().sort((a,b)=>a-b)
      return {median:sorted[a.length>>1],p95:sorted[Math.floor(a.length*.95)],max:sorted.at(-1)}
    }
    // Only the validation harness reads final colors, outside the performance loop.
    const sample=async scale=>{
      camera.scale=scale
      state.deterministicFields=true
      await fields.update(gpu.fieldView(camera,state,null),true,false)
      gpu.draw(camera,state)
      const out=new Uint8Array(canvas.width*canvas.height*4)
      read(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,out)
      if(gl.getError()||gpu.error)throw Error('Final image check failed')
      return out
    }
    const crossings=[]
    for(const level of [1,2,3,4]){
      let lo=100,hi=40000
      for(let k=0;k<32;k++){
        camera.scale=(lo+hi)/2
        if(fields.measure(gpu.fieldView(camera,state,null)).lod<level)lo=camera.scale
        else hi=camera.scale
      }
      const a=await sample(lo*.99999),b=await sample(hi*1.00001)
      let sum=0,jump=0,min=255,max=0
      for(let i=0;i<a.length;i+=4){
        let diff=0
        for(let j=0;j<3;j++)diff+=Math.abs(a[i+j]-b[i+j])
        min=Math.min(min,a[i]);max=Math.max(max,a[i])
        sum+=diff
        if(diff>3*16)jump++
      }
      crossings.push({level,scale:lo,mean:sum/(a.length*.75),jumpFraction:jump/(a.length/4),range:max-min})
    }
    state.layer='background'
    state.populationOverlay=state.buildingOverlay=state.economyOverlay=true
    camera.scale=25
    await gpu.demographics.prepare(state)
    await gpu.loadTerrainWindows(camera,state)
    gpu.draw(camera,state)
    const crop=()=>{
      const bytes=new Uint8Array(96*96*4)
      read(canvas.width/2-48,canvas.height/2-48,96,96,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
      return bytes
    }
    const both=crop(),differences=[]
    for(const key of ['populationOverlay','buildingOverlay']){
      state[key]=false
      gpu.draw(camera,state)
      const one=crop()
      differences.push(one.filter((v,i)=>v!==both[i]).length)
      state[key]=true
    }
    gpu.draw(camera,state)
    const detail=gpu.demographics.details.map(d=>({layer:d.layer,fine:d.window(1)?.plan.fine,
      bytes:d.window(1)?.bytes.length,rawBefore:d.window(1)?.counts.length}))
    for(const d of gpu.demographics.details)d.sample(13.405,52.52)
    for(let j=0;j<600&&gpu.demographics.details.some(d=>d.probe);j++)await new Promise(r=>setTimeout(r,20))
    for(const [i,d] of gpu.demographics.details.entries()){
      detail[i].rawAfter=d.window(1)?.counts.filter(Boolean).length
      detail[i].value=d.sample(13.405,52.52)?.density
    }
    const densityTimes=[]
    state.deterministicFields=false
    state.regionInteracting=state.zoomMotion=true
    prev=await raf()
    for(let i=1;i<=120;i++){
      const t=await raf()
      densityTimes.push(t-prev)
      prev=t
      camera.scale=25*Math.pow(4,1-Math.abs(1-i/60))
      pending.push(gpu.loadTerrainViewport(camera,state))
      gpu.draw(camera,state)
    }
    await Promise.all(pending)
    if(gl.getError()||gpu.error)throw Error('Density rendering failed')
    gpu.dispose()
    return {width,renderer,drawn,levels:[...levels],loaded:[...loaded],fps:300000/intervals.reduce((a,b)=>a+b),
      intervals:stats(intervals),submit:stats(submits),readbacks,crossings,detail,differences,densityIntervals:stats(densityTimes)}
  },Number(process.env.NOMOS_ZOOM_WIDTH||960))
  console.log(JSON.stringify({...report,windows:windows.length,displayTiles:tiles.filter(t=>t.endsWith('.display.gz')).length,errors},null,2))
  assert.doesNotMatch(report.renderer,/SwiftShader|llvmpipe|software/i)
  assert.equal(report.readbacks,0)
  assert.equal(report.drawn,300)
  assert.equal(report.loaded.length,4)
  assert.ok(windows.length&&windows.every(q=>q.layout==='planar'))
  assert.ok(report.crossings.every(c=>c.range>10&&c.mean<1&&c.jumpFraction<.01))
  assert.ok(report.detail.every(d=>d.fine&&d.bytes&&!d.rawBefore&&d.rawAfter===1&&Number.isFinite(d.value)))
  assert.ok(report.differences.every(n=>n>0))
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await host?.close()
  await rm(runtimeDir,{recursive:true,force:true})
}
