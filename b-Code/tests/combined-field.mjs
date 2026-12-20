// Run after building 052. Exercise its production worker, host, WebGL shaders and installed field packs.
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

const root=resolve(import.meta.dirname,'../../../2026-052-NomosCore')
const {ensureHostHandle}=createRequire(resolve(root,'package.json'))('@nomos/core/host-client')
const src=resolve(root,'b-code-图引擎/src')
const bundle=await build({stdin:{contents:"export {NomosGPU} from './gpu.ts';export {NomosLineFields} from './line-fields.ts'",resolveDir:src,loader:'ts'},tsconfig:resolve(src,'../tsconfig.json'),
  bundle:true,format:'iife',globalName:'engine',write:false})
const runtimeDir=await mkdtemp(resolve(tmpdir(),'nomos-field-'))
let host,browser
try{
  host=await ensureHostHandle('http://127.0.0.1:0',{root,runtimeDir})
  browser=await chromium.launch({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer','--force_high_performance_gpu']})
  const page=await browser.newPage()
  const errors=[]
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
    const gpu=await engine.NomosGPU.create(canvas,false,{flat:true,front:true})
    const gl=gpu.gl,ext=gl.getExtension('WEBGL_debug_renderer_info')
    const renderer=gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    const state={width:canvas.width,height:canvas.height,projection:'flat',layer:'resistance',displayQuality:1,
      terrainFractal:false,phaseShift:0,heightOverlay:false,landscapeOverlay:true,economyOverlay:false}
    const camera={x:1492237,y:6894699,scale:26000}
    const read=gl.readPixels.bind(gl)
    let readbacks=0
    gl.readPixels=(...args)=>{readbacks++;return read(...args)}
    const raf=()=>new Promise(r=>requestAnimationFrame(r))
    await gpu.loadGlobal()
    await gpu.ensureResistanceAtlas()
    new engine.NomosLineFields(document.createElement('canvas'),()=>{},()=>{})
    const intervals=[]
    await gpu.loadTerrainViewport(camera,state)
    await gpu.ensureProgram(state,false)
    const initial=gpu.draws
    for(let i=0;i<45;i++){
      intervals.push(await raf())
      camera.scale=26000*Math.pow(2400/26000,i/44)
      gpu.draw(camera,state)
      if(gl.getError()||gpu.error)throw Error(gpu.error||'WebGL error')
    }
    // Explicit validation only, after counting production draws and readbacks.
    const pixels=new Uint8Array(960*540*4)
    read(0,0,960,540,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    const range=new Set(pixels).size
    const fbo=gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,gpu.resistanceAtlas,0)
    const atlas=new Uint8Array(128*64*4)
    read(0,0,128,64,gl.RGBA,gl.UNSIGNED_BYTE,atlas)
    const error=gl.getError()
    const ref=new Uint8Array(await (await fetch('/_engine/fields/frontline/landscape')).arrayBuffer())
    let delta=0
    for(let i=0;i<ref.length;i++)delta=Math.max(delta,Math.abs(ref[i]-atlas[4*i]))
    await gpu.ensureProgram({...state,projection:'globe'},false)
    return {renderer,readbacks,error,delta,range,bytes:ref.length,draws:gpu.draws-initial,
      median:intervals.slice(1).map((t,i)=>t-intervals[i]).sort((a,b)=>a-b)[22]}
  },960)
  console.log(report,errors)
  assert.doesNotMatch(report.renderer,/swiftshader/i)
  assert.equal(report.readbacks,0)
  assert.equal(report.error,0)
  assert.equal(report.draws,45)
  assert.equal(report.bytes,8192)
  assert.ok(report.delta<=1&&report.range>20)
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await host?.close()
  await rm(runtimeDir,{recursive:true,force:true})
}
