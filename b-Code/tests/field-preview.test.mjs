import {build} from 'esbuild'
import {launchChromium} from '../../b-code-共享组件/media/host/chromium.mjs';
import {resolve} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

test('NOMOS-MAP-DIRECTORY-002 anonymous grid, dated points and mesh share the GPU preview slot',async()=>{
 const root=resolve(import.meta.dirname,'../../b-code-共享组件')
 const {outputFiles}=await build({stdin:{contents:`
  export {createFieldPreview} from './viewer/field-preview'
  export {GlobeCamera,compilePolityField,admitted} from '../../2026-052-NomosCore/b-code-图引擎/src/component-api'
 `,resolveDir:root,loader:'ts'},tsconfig:resolve(root,'tsconfig.json'),bundle:true,format:'iife',globalName:'api',write:false})
 const browser=await launchChromium({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer']})
 try{
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e))
  await page.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await page.goto('http://localhost/')
  // map-fields and map-tools ship as independent viewer bundles.
  await page.addScriptTag({content:outputFiles[0].text+';window.mainApi=api'})
  await page.addScriptTag({content:outputFiles[0].text})
  const result=await page.evaluate(async()=>{
   const life=new AbortController(),errors=[]
   const stats={linkProgram:0,drawArrays:0,bufferData:0,getUniformLocation:0,readPixels:0}
   const proto=WebGL2RenderingContext.prototype
   let gl
   for(const name of Object.keys(stats)){
    const original=proto[name]
    proto[name]=function(...args){gl=this;stats[name]++;return original.apply(this,args)}
   }
   const size=128,ctx=document.createElement('canvas').getContext('2d')
   ctx.canvas.width=ctx.canvas.height=size
   const camera={x:0,y:0,scale:1000},frame={ctx,width:size,height:size,camera,dpr:1,state:{}}
   let draw,ready,count=0
   const map={
    registerLayer(slot,fn){if(slot!=='overlay'||draw)throw Error('preview slot leaked');draw=fn;return ()=>{draw=undefined}},
    async previewLayer(){},invalidate(){ready?.()},
    map:{
     async getLayers(){return {layers:[{id:'anonymous',available:true,time:'timeline'}]}},
     async readGrid(q){
      count++
      const n=q.width*q.height,values=new Float64Array(n),coverage=new Uint8Array(n)
      const labels=q.date==='1950-01-01'?[[],['one','two']]:undefined
      values.fill(labels?1:q.date==='1900-01-01'?-15:15)
      coverage.fill(q.date==='1800-01-01'?0:1)
      return {...q,bands:[{id:q.layers[0],coverage,values,labels}]}
     },
     async readFieldPoints(){
      const b=new ArrayBuffer(28),v=new DataView(b)
      v.setFloat64(0,10000,true);v.setUint32(16,13,true)
      v.setInt32(20,0,true);v.setInt32(24,1,true)
      return b
     }
    }
   }
   const channel=api.createFieldPreview(map,life.signal,e=>errors.push(e.message))
   function pixel(date,x=64){
    frame.state.historyDate=date
    ctx.clearRect(0,0,size,size);draw(frame)
    return [...ctx.getImageData(x,64,1,1).data]
   }
   async function grid(date){
    const next=new Promise(resolve=>{ready=resolve})
    pixel(date);await next
    return pixel(date)
   }
   // Simulate the main layer having already resolved the current day.
   const vertices=new Float32Array([-2e4,-2e4,2e4,-2e4,0,2e4])
   const source={origin:[0,0],owner:'example',vertices:btoa(String.fromCharCode(...new Uint8Array(vertices.buffer))),
    spans:[],inks:['admitted'],plan:[[0,0,3,0]]}
   const sources=[source,{...source,first:'2100-01-01',vertices:'invalid inactive data!'}]
   window.fetch=async()=>Response.json(sources)
   map.fields={polityPartitions:{load:async()=>({sources,at:()=>[{source,value:source.plan[0]}]})}}
   const resolve=module=>module.compilePolityField(source,{admitted:module.admitted}).at('2000-01-01')
   if(resolve(mainApi).vertices!==resolve(api).vertices)
    throw Error('duplicate mesh decoding')
   const field={preview:'polity-subdivision'}
   await channel.show(field)
   const initial=pixel('2000-01-01')
   await new Promise(requestAnimationFrame)
   const repeat=pixel('2000-01-01'),idle={...stats}
   const {antialias}=gl.getContextAttributes()
   camera.x=50000
   const moved=pixel('2000-01-01')
   camera.x=0
   frame.width=3840;frame.height=2160;frame.dpr=2
   draw(frame)
   const pixels=gl.drawingBufferWidth*gl.drawingBufferHeight
   frame.height=frame.width=size;frame.dpr=1
   const tilted=new api.GlobeCamera()
   tilted.syncFromMercator(camera);tilted.pitch=Math.PI/4
   frame.globeFrame=tilted.frame(size,size)
   const front=pixel('2000-01-01')
   tilted.lon=Math.PI
   frame.globeFrame=tilted.frame(size,size)
   const back=pixel('2000-01-01')
   frame.globeFrame=null
   const changed={...stats}
   await channel.show({id:'anonymous'})
   const warm=await grid('2000-01-01'),cold=await grid('1900-01-01'),none=await grid('1800-01-01')
   const category=await grid('1950-01-01')
   await channel.show({id:'another',preview:'dated-points'})
   const dot=pixel('1970-01-01',74),expired=pixel('1970-01-02',74)
   const globe=new api.GlobeCamera()
   globe.syncFromMercator(camera)
   frame.globeFrame=globe.frame(size,size)
   const sphere=pixel('1970-01-01',74)
   frame.globeFrame=null
   const triangle={origin:[0,0],vertices:new Float32Array([-2e4,-2e4,2e4,-2e4,0,2e4]),
    spans:[{first:0,count:3,ink:{rgb:[30,180,150],alpha:1}}]}
   await channel.show(undefined,undefined,()=>[triangle])
   const face=pixel('2000-01-01')
   frame.state.exportMode=true
   const exported=pixel('2000-01-01')
   frame.state.exportMode=false
   const line={...triangle,primitive:'lines',vertices:new Float32Array([-2e4,-500,2e4,-500]),
    spans:[{...triangle.spans[0],count:2}]}
   await channel.show(undefined,undefined,()=>[line])
   const stroke=pixel('2000-01-01')
   await channel.reset()
   life.abort()
   return {initial,repeat,moved,front,back,pixels,antialias,idle,changed,stats,warm,cold,none,category,dot,expired,sphere,face,stroke,exported,count,errors,leak:!!draw}
  })
  assert.deepEqual(result.errors,[])
  assert.equal(result.antialias,false)
  assert.ok(result.pixels>1_900_000&&result.pixels<=2_000_000)
  assert.equal(result.idle.linkProgram,1)
  assert.equal(result.idle.drawArrays,1)
  assert.equal(result.changed.bufferData,1)
  assert.equal(result.changed.getUniformLocation,result.idle.getUniformLocation)
  assert.equal(result.stats.linkProgram,3)
  assert.equal(result.stats.readPixels,0)
  assert.equal(result.initial[3],255)
  assert.deepEqual(result.repeat,result.initial)
  assert.equal(result.moved[3],0)
  assert.equal(result.front[3],255)
  assert.equal(result.back[3],0)
  assert.ok(result.count>0&&result.count<=128)
  assert.ok(result.warm[0]>result.warm[2]&&result.cold[0]<result.cold[2],JSON.stringify(result))
  assert.equal(result.none[3],0)
  assert.ok(result.category[3]>0)
  assert.equal(result.exported[3],0)
  assert.deepEqual(result.stroke,result.face)
  assert.equal(result.dot[3],255)
  assert.equal(result.expired[3],0)
  assert.equal(result.sphere[3],255)
  assert.deepEqual(result.face,[30,180,150,255])
  assert.equal(result.leak,false)
 }finally{await browser.close()}
})
