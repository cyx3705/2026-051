import {build} from 'esbuild'
import {launchChromium} from '../../b-code-共享组件/media/host/chromium.mjs';
import {resolve} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

// Only the browser integration test sees engine internals. Production modules use component-api.
test('NOMOS-MAP-GPU-001 WebGL2 converts field windows, densities, control and polar gaps in GPU memory',async()=>{
const src=resolve(import.meta.dirname,'../../../2026-052-NomosCore/b-code-图引擎/src')
const {outputFiles}=await build({stdin:{contents:`
 export {PHASE_UPLOAD} from './gpu-shader'
 export {TextureTransfer,GPUFieldPlanes} from './webgl-programs'
 export {DensityTexture} from './demographic-fields'
 export {GlobalFieldWindows} from './global-field-windows'
 export {CountryFillGPU} from './country-fill-gpu'
 export {packCountryBatches} from './country-geometry'
 export {photoMap} from '../../../2026-051-NomosModules/b-code-拍照模式/viewer/photo-map'
 export {NomosLineFields} from './line-fields'
 export {GlobeCamera} from './globe'
 export {createArcticWater,arcticRegion} from '../../../2026-051-NomosModules/b-code-历史地图/viewer/render-layers'
`,resolveDir:src,loader:'ts'},tsconfig:resolve(src,'../tsconfig.json'),bundle:true,format:'iife',globalName:'testGPU',write:false})
const b=await launchChromium({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer']})
try{
 const p=await b.newPage()
 await p.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
 await p.goto('http://localhost/')
 await p.addScriptTag({content:outputFiles[0].text})
 const result=await p.evaluate(async()=>{
  const {DensityTexture,GlobalFieldWindows,NomosLineFields}=testGPU
  const gl=document.createElement('canvas').getContext('webgl2')
  if(!gl)throw Error('missing WebGL2')
  gl.getExtension('EXT_color_buffer_float')
  const fbo=gl.createFramebuffer()
  function check(){const e=gl.getError();if(e)throw Error('GL error '+e)}
  function read(tex,w,h,layer=-1){
   gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
   if(layer<0)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
   else gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tex,0,layer)
   const a=layer<0?new Float32Array(w*h*4):new Uint8Array(w*h*4)
   gl.readPixels(0,0,w,h,gl.RGBA,layer<0?gl.FLOAT:gl.UNSIGNED_BYTE,a)
   gl.bindFramebuffer(gl.FRAMEBUFFER,null)
   check()
   return [...a].filter((_,i)=>layer<0||i%4===0)
  }
  const phase=new testGPU.TextureTransfer(gl,testGPU.PHASE_UPLOAD,4)
  const target=gl.TEXTURE_2D_ARRAY
  gl.bindTexture(target,gl.createTexture())
  gl.texStorage3D(target,1,gl.RGBA8,512,512,2)
  for(const i of [0,1])phase.upload(512*512,[],[512,i,0,0],null,()=>{
   gl.texSubImage3D(target,0,0,0,i,512,512,1,gl.RGBA,gl.UNSIGNED_BYTE,0)
  })
  phase.dispose()
  const colors=[]
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
  for(const [i,x,y] of [[0,0,0],[0,511,511],[1,0,0],[1,511,511]]){
   gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY),0,i)
   const pixel=new Uint8Array(4)
   gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
   colors.push([...pixel])
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  check()
  const cache=new GlobalFieldWindows(gl,()=>{})
  const tex=cache.texture(2,2,null)
  cache.uploadRows(tex,{w:2,h:2,fields:['coast','height','economy']},new Float32Array([1,4,7,10,2,5,8,11,3,6,9,12]),0,2)
  check()
  const raw=read(tex,2,2)
  const dt=new DensityTexture(gl,1,'densityLocal')
  const slice=(codes)=>({plan:{files:['data','empty',''],fine:true,size:4,level:3,north:50},width:12,height:4,
    bytes:new Uint8Array(Array(4).fill([...codes,1,1,1,1,0,0,0,0]).flat())})
  dt.bind({densityLocal:null},[slice([1,86,101,116]),slice([1,128,181,255])],null)
  check()
  const density=read(dt.texture,12,4,0),building=read(dt.texture,12,4,1)
  const lines=Object.create(NomosLineFields.prototype)
  Object.assign(lines,{gl,maskProgram:null,controlTexture:gl.createTexture()})
  const model={width:2,height:2,domain:new Uint8Array([1,0,1,0])}
  const field=Float32Array.from({length:20},(_,i)=>i-4)
  lines.uploadControl({model,field,occupation:new Float32Array([1,2,3,4,5,6,7,8])})
  check()
  const control=read(lines.controlTexture,2,2)
  lines.uploadControl({model,field})
  const cleared=read(lines.controlTexture,2,2)
  const globe=new testGPU.GlobeCamera()
  globe.lat=1.40;globe.scale=17000
  const frame=globe.frame(1920,1080)
  const pole=globe.projectLonLat(0,Math.PI/2,frame)
  const surface=new OffscreenCanvas(960,540),ctx=surface.getContext('2d')
  const rect=testGPU.arcticRegion(surface,globe,frame)
  const x=Math.floor(pole.x/2),y=Math.floor(pole.y/2)
  ctx.fillStyle='rgb(100,160,170)';ctx.fillRect(0,0,960,540)
  ctx.fillStyle='black';ctx.fillRect(x,y,1,1);ctx.fillRect(rect.x,rect.y,1,1)
  ctx.fillStyle='rgb(10,20,30)';ctx.fillRect(x+1,y,1,1)
  ctx.clearRect(x+2,y,1,1)
  const water=testGPU.createArcticWater()
  const get=ctx.getImageData
  ctx.getImageData=()=>{throw Error('polar pass read back the canvas')}
  try{await water.draw(surface,globe,frame)}finally{ctx.getImageData=get;water.dispose()}
  const polePixels=[...ctx.getImageData(x,y,3,1).data]
  const corner=[...ctx.getImageData(rect.x,rect.y,1,1).data]
  // NOMOS-MAP-BORDER-012. A blank vector reference makes every sampled
  // stroke attributable to the final visible interface of the two fields.
  const fill=await testGPU.CountryFillGPU.create()
  const reference=document.createElement('canvas')
  reference.width=reference.height=128
  const atlas=(owner)=>fill.init([{id:owner,bounds:[0,-9000,9000,9000],
   rings:[[[0,-9000],[9000,-9000],[9000,9000],[0,9000]]]}])
  const underlay=(owner,west,east,contact=true)=>({
   owner,underlay:true,contact,origin:[0,0],
   vertices:new Float32Array([west,-9000,east,-9000,east,9000,west,-9000,east,9000,west,9000]),
   spans:[{first:0,count:6,ink:{rgb:[119,155,171],alpha:1}}]
  })
  const draw=(fields,scale=100)=>{
   fill.render({x:0,y:0,scale},128,128,1,{regionFill:true,regionBorderOverlay:true,exportMode:true,
    regionReferenceFrame:{canvas:reference,nationalFade:true,styled:true},politySubdivisions:fields},'','',false)
   const alpha=x=>fill.referenceSurface.getImageData(x,64,1,1).data[3]
   return [alpha(32),alpha(62),alpha(65),alpha(70)]
  }
  const claim=underlay('A',-3200,9000)
  const contacts=[],borders=[]
  try{
   atlas('B')
   contacts.push(draw([claim]),draw([underlay('A',-3200,9000,false)]),draw([claim],150))
   atlas('A')
   contacts.push(draw([claim]))
   atlas('B')
   contacts.push(draw([underlay('A',-3200,-1200)]),draw([claim]))
   // With the atlas outside the view, only two visible claims can meet.
   fill.init([{id:'C',bounds:[20000,0,21000,1000],rings:[[[20000,0],[21000,0],[21000,1000],[20000,1000]]]}])
   contacts.push(draw([claim,underlay('B',0,9000)]))
   // Only adjacent, distinct atlas owners may keep a national reference stroke.
   const pen=reference.getContext('2d')
   pen.fillStyle='#ff00ff'
   pen.fillRect(61,0,6,128)
   const block=(id,x,y)=>({id,bounds:[x,-9000,y,9000],rings:[[[x,-9000],[y,-9000],[y,9000],[x,9000]]]})
   const grade={...underlay('A',-9000,0),underlay:false,contact:false}
   fill.init([block('A',-9000,9000)])
   borders.push(draw([grade]))
   fill.init([block('A',-9000,0),block('B',0,9000)])
   borders.push(draw([]),draw([grade]),draw([grade],150))
   const blank=document.createElement('canvas')
   blank.width=blank.height=128
   fill.render({x:0,y:0,scale:100},128,128,1,{regionFill:true,regionBorderOverlay:true,exportMode:true,
    regionReferenceFrame:{canvas:blank,nationalFade:true,styled:true}},'','',false)
   if(!fill.referenceSurface.getImageData(63,64,1,1).data[3])throw Error('missing owner edge on blank reference')
   fill.init([block('A',-9000,9000)])
   borders.push(draw([grade]))
   // Expand A across B, then transfer part of C. The vector reference
   // still contains A/B and only fragments of B/C. Check the final ink.
   for(const spatial of [false,true]){
    const scale=spatial?2048:128
    const strip=(id,l,r)=>{
     const x=l*scale,y=r*scale,h=80*scale
     return {id,bounds:[x,-h,y,h],rings:[[[x,-h],[y,-h],[y,h],[x,h]]]}
    }
    const countries=[strip('A',-4000,-32),strip('B',-32,0),strip('C',0,48)]
    fill.init(countries)
    const fragments=document.createElement('canvas')
    fragments.width=fragments.height=128
    const pen=fragments.getContext('2d')
    pen.fillStyle='#ff00ff'
    pen.fillRect(30,0,4,128)
    pen.fillRect(62,0,4,24)
    pen.fillRect(62,104,4,24)
    const regionReferenceFrame={canvas:fragments,nationalFade:true,styled:true,spatial}
    const merge={level:0,source:'B',destination:'A'}
    const merged=testGPU.photoMap([merge])
    const expanded=testGPU.photoMap([merge,{level:1,destination:'A',geometry:[strip('A',0,20).rings]}])
    for(const [countryPaintMap,edge] of [[merged,64],[expanded,84],[merged,64]]){
     fill.render({x:0,y:0,scale},128,128,1,{regionFill:true,regionBorderOverlay:true,
      liveComposite:true,paintCountries:countries,countryPaintMap,regionReferenceFrame},'','',false)
     const pixels=fill.referenceSurface.getImageData(0,0,128,128).data
     const peak=(x,y)=>Math.max(...[-2,-1,0,1].map(dx=>pixels[(y*128+x+dx)*4+3]))
     let gaps=0,stale=0
     for(let y=4;y<124;y++){
      if(peak(edge,y)<90)gaps++
      if(peak(32,y)||peak(112,y)||peak(edge===64?84:64,y))stale++
     }
     const error=fill.gl.getError()
     if(gaps||stale||error)throw Error(JSON.stringify({spatial,edge,gaps,stale,error}))
    }
   }
   // The same edited border must survive zooming past the paint-tile
   // threshold even with the independent administrative layer muted.
   const x=1450000,y=6400000
   const region=(id,l,r)=>({id,bounds:[l,y-500000,r,y+500000],
    rings:[[[l,y-500000],[r,y-500000],[r,y+500000],[l,y+500000],[l,y-500000]]]})
   const countries=[region('A',-7500000,x-250000),region('B',x-250000,x-120000),region('C',x-120000,x+450000)]
   fill.init(countries)
   const countryPaintMap=testGPU.photoMap([{level:0,source:'B',destination:'A'},
    {level:2,destination:'A',geometry:[region('A',x-120000,x).rings]}])
   for(const scale of [3072,2048,1500,1024,1023,900,600,300,150,1024,2400]){
    fill.render({x,y,scale},128,128,1,{regionFill:true,regionBorderOverlay:true,liveComposite:true,
     blend:{borders:0,regionFill:1},polityInkGain:1,paintCountries:countries,countryPaintMap,
     regionReferenceFrame:{canvas:blank,nationalFade:true,styled:true,spatial:scale>=1024}},'','',false)
    const rgba=fill.referenceSurface.getImageData(62,4,4,120).data
    for(let i=0;i<rgba.length;i+=16){
     if(Math.max(rgba[i+3],rgba[i+7],rgba[i+11],rgba[i+15])<90)throw Error('edited border lost at scale '+scale+' row '+i/16)
    }
   }
   // Exercise the real interactive attachments. Restoring an earlier zoom
   // must preserve fill and frontier pixels, and never survive an undo.
   const live=await testGPU.CountryFillGPU.create(undefined,true)
   try{
    live.init(countries)
    const partition={...grade,owner:'C',origin:[x,y],
     vertices:new Float32Array([0,-90000,90000,-90000,90000,90000,0,-90000,90000,90000,0,90000])}
    let subdivision
    const render=(scale,paint,zoomMotion=true,land)=>{
     live.render({x,y,scale},128,128,1,{regionFill:true,regionBorderOverlay:true,liveComposite:true,
      ...(land?{[Symbol.for('nomos.frameLand')]:land}:{}),
      zoomMotion,paintCountries:countries,countryPaintMap:paint,politySubdivision:subdivision,
      regionReferenceFrame:{canvas:blank,nationalFade:true,styled:true,spatial:!!paint&&scale>=1024}},'','',false)
     const ctx=document.createElement('canvas').getContext('2d')
     ctx.drawImage(live.canvas,0,0)
     ctx.drawImage(live.referenceSurface.canvas,128,0)
     if(live.gl.getError())throw Error('invalid atlas attachment')
     return ctx.getImageData(0,0,256,128).data
    }
    for(const paint of [undefined,countryPaintMap]){
     subdivision=paint?partition:undefined
     const before=render(1250,paint)
     render(850,paint)
     render(590,paint)
     const builds=live.builds
     const after=render(1250,paint)
     if(live.builds!==builds||!before.every((v,i)=>v===after[i]))throw Error('zoom return rebuilt or changed the map')
     if(live.zoomHistory.reduce((n,c)=>n+c.bytes,0)>96*1024*1024)throw Error('zoom atlas budget')
    }
    render(850,countryPaintMap)
    const undone=render(1250,undefined)
    if(live.zoomHistory.length||undone[(64*256+128+63)*4+3])throw Error('stale border after undo')
    // Force a triangle across a page boundary and compare with the
    // identical mesh in a single VBO, including its national outline.
    subdivision=undefined
    const original=testGPU.packCountryBatches(countries,undefined,true)
    live.initPacked(original)
    const expected=render(1250,undefined)
    const settled=render(1250,undefined,false)
    const offset=16383-original.batches.at(-1).ringFirst[0],vertices=new Float32Array(16*1024*1024+2)
    vertices.set(original.vertices,offset*2)
    const batches=original.batches.map(b=>({...b,quadFirst:b.quadFirst+offset,
     ringFirst:b.ringFirst.map(i=>i+offset)}))
    const commit=await live.stagePacked({...original,vertices,batches},new AbortController().signal)
    commit()
    const paged=render(1250,undefined)
    if(!expected.some(Boolean)||!expected.every((v,i)=>v===paged[i]))throw Error('paged territory differs')
    if(live.baseVertices.pages?.resident.size!==2)throw Error('unexpected geometry page uploads')
    render(590,undefined)
    render(1250,undefined)
    const restored=render(1250,undefined,false)
    if(!settled.every((v,i)=>v===restored[i])||live.zoomHistory.length)throw Error('zoom did not settle to the full blend')
    render(5100,undefined)
    const outwardBuilds=live.builds
    const returned=render(1250,undefined)
    if(live.builds!==outwardBuilds||!settled.every((v,i)=>v===returned[i]))
     throw Error('outward zoom lost the original blend or border')
    // Early transfer must produce the exact same pixels as replaying
    // the terrain pass, including after a same-size mask replacement.
    const mask=document.createElement('canvas')
    mask.width=mask.height=128
    const brush=mask.getContext('2d')
    let transfers=0
    const fallback={transfer(write){transfers++;write(mask)}}
    const early={transfer(){throw Error('replayed an already staged land mask')}}
    brush.fillStyle='white'
    brush.fillRect(0,0,64,128)
    const latePixels=render(1250,undefined,false,fallback)
    live.receiveLand(early,mask)
    const earlyPixels=render(1250,undefined,false,early)
    if(transfers!==1||!latePixels.every((v,i)=>v===earlyPixels[i]))throw Error('land transfer changed pixels')
    brush.fillRect(64,0,64,128)
    const next={...early}
    live.receiveLand(next,mask)
    const changed=render(1250,undefined,false,next)
    if(changed.every((v,i)=>v===earlyPixels[i]))throw Error('stale land mask')
    // A high-DPI overlay may exceed the terrain buffer in both directions.
    // Compare final pixels with an independent renderer and an asymmetric coast.
    const host=document.createElement('canvas')
    host.width=83;host.height=97
    const device=host.getContext('webgl2',{antialias:false,preserveDrawingBuffer:true})
    const pool=new testGPU.GPUFieldPlanes(device)
    const shared=await testGPU.CountryFillGPU.create(undefined,true,pool)
    const reference=pool.target()
    const clear=(target,w,h,r,g,b,a)=>{
     device.bindFramebuffer(device.FRAMEBUFFER,target.write(w,h))
     device.clearColor(r,g,b,a)
     device.clear(device.COLOR_BUFFER_BIT)
    }
    const reject=fn=>{try{fn()}catch{return}throw Error('accepted stale or foreign plane')}
    try{
     shared.initPacked(original)
     clear(pool.terrain,83,97,0,1,0,1)
     pool.publishTerrain()
     clear(reference,128,128,0,0,0,0)
     const edges=reference.publish('top-left')
     clear(pool.land,128,128,0,0,0,1)
     device.enable(device.SCISSOR_TEST)
     device.scissor(0,0,128,81)
     device.clearColor(1,1,1,1)
     device.clear(device.COLOR_BUFFER_BIT)
     device.disable(device.SCISSOR_TEST)
     const coast=pool.land.publish('top-left')
     reject(()=>coast.bind(live.gl,0))
     brush.clearRect(0,81,128,47)
     const expected=render(1250,undefined,false,{...fallback})
     pool.batch(()=>shared.render({x,y,scale:1250},128,128,1,{
      [Symbol.for('nomos.frameLand')]:{plane:coast},regionFill:true,regionBorderOverlay:true,
      liveComposite:true,paintCountries:countries,
      regionReferenceFrame:{plane:edges,nationalFade:true,styled:true}
     },'','',false))
     shared.plane.bind(device,0)
     const ctx=document.createElement('canvas').getContext('2d')
     ctx.drawImage(shared.canvas,0,0);ctx.drawImage(shared.referenceSurface.canvas,128,0)
     const pixels=ctx.getImageData(0,0,256,128).data
     if(!expected.every((v,i)=>v===pixels[i]))throw Error('shared view changed pixels')
     ctx.drawImage(host,0,0)
     if(ctx.getImageData(0,0,1,1).data[1]!==255)throw Error('terrain overwritten by overlay')
     clear(pool.land,128,128,1,1,1,1)
     reject(()=>coast.bind(device,0))
     clear(reference,81,60,0,0,0,0)
     reject(()=>edges.bind(device,0))
     if(device.getError())throw Error('shared plane GL error')
    }finally{shared.dispose();reference.dispose();pool.dispose()}
    if(device.isContextLost())throw Error('borrower destroyed shared context')
   }finally{live.dispose()}
  }finally{fill.dispose()}
  return {borders,contacts,colors,polePixels,corner,raw,density,building,control,cleared}
 })
 for(const [i,[,left,right]] of result.borders.entries()){
  if(i===0||i===4)assert.equal(left+right,0,'same owner, different grade')
  else assert.ok(left>90&&right>90,'missing national outline '+JSON.stringify(result.borders))
 }
 for(const [i,row] of result.contacts.entries()){
  const [coast,left,right,outside]=row
  assert.equal(coast+outside,0,'unowned margin must stay clear')
  if([0,2,5,6].includes(i))assert.ok(left>90&&right>90,'missing thick interface '+row)
  else assert.equal(left+right,0,'unexpected interior or isolated stroke '+row)
 }
 assert.deepEqual(result.colors,[[227,214,190,255],[146,177,124,255],[55,104,123,255],[23,56,72,255]])
 assert.deepEqual(result.raw,[2,0,1,3,5,0,4,6,8,0,7,9,11,0,10,12])
 for(let row=0;row<4;row++){
  assert.deepEqual(result.density.slice(row*12,row*12+12),[1,86,101,116,1,1,1,1,0,0,0,0])
  assert.deepEqual(result.building.slice(row*12,row*12+12),[1,128,181,255,1,1,1,1,0,0,0,0])
 }
 assert.deepEqual(result.control,[-4,1,1,2,1,0,3,4,6,1,5,6,11,0,7,8])
 assert.deepEqual(result.cleared,[-4,1,0,0,1,0,0,0,6,1,0,0,11,0,0,0])
 assert.deepEqual(result.polePixels,[100,160,170,255,10,20,30,255,0,0,0,0])
 assert.deepEqual(result.corner,[0,0,0,255])
}finally{await b.close()}
})
