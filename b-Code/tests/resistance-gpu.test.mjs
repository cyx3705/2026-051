import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

test('resistance uses the terrain context, widths, relief barrier and traffic simultaneously',async()=>{
 const src=resolve(import.meta.dirname,'../../../2026-052-NomosCore/b-code-图引擎/src')
 const {outputFiles}=await build({stdin:{contents:`
   export {NomosGPU} from './gpu'
   export {NOMOS_GPU_VS} from './gpu-shader'
   export {NomosLineFields} from './line-fields'
   export {combinedGLSL} from '../../b-算子库/11-多尺度算子/fieldRender/ops'
 `,resolveDir:src,loader:'ts'},tsconfig:resolve(src,'../tsconfig.json'),bundle:true,format:'iife',globalName:'lib',write:false})
 const browser=await chromium.launch({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer']})
 try{
  const page=await browser.newPage()
  await page.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await page.goto('http://localhost/')
  await page.addScriptTag({content:outputFiles[0].text})
  const result=await page.evaluate(async()=>{
   const {NomosGPU,NomosLineFields,NOMOS_GPU_VS,combinedGLSL}=lib
   const canvas=document.createElement('canvas')
   canvas.width=canvas.height=65
   const gl=canvas.getContext('webgl2',{failIfMajorPerformanceCaveat:true})
   if(!gl||!gl.getExtension('EXT_color_buffer_float'))throw Error('WebGL2 float target required')
   function program(vs,fs){
    const p=gl.createProgram()
    for(const [kind,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
     const shader=gl.createShader(kind)
     gl.shaderSource(shader,source)
     gl.compileShader(shader)
     if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
     gl.attachShader(p,shader)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
    return p
   }
   for(const flat of [true,false])for(const front of [true,false])
    gl.deleteProgram(program(NOMOS_GPU_VS,NomosGPU.fragmentSource({flat,front,solar:!flat,nativeOnly:true})))
   // The ordinary border and water paint program is separate from the resistance mask.
   const ordinary=new NomosLineFields(document.createElement('canvas'),()=>{},()=>{})
   await ordinary.contourReady
   ordinary.dispose()
   const lines=new NomosLineFields(canvas,()=>{},()=>{},undefined,false,undefined,gl)
   await lines.contourReady
   const camera={x:0,y:0,scale:100}
   const state={width:65,height:65,layer:'resistance',deterministicFields:true,projection:'flat',fieldQuality:1}
   function install(manager,radius){
    const vao=gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-5000,0,5000,0,radius,radius,0,0]),gl.STATIC_DRAW)
    for(let i=0;i<2;i++){
     gl.enableVertexAttribArray(i)
     gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,i*16)
     gl.vertexAttribDivisor(i,1)
    }
    gl.bindVertexArray(null)
    Object.assign(manager,{activeWater:()=>({}),riverTransition:()=>undefined,
     visibleTiles:()=>[{vao,origin:[0,0],count:1}],tileVao:()=>vao})
   }
   install(lines.waterTiles,150)
   install(lines.divideTiles,1)
   install(lines.trafficTiles,12)
   const p=program(`#version 300 es
   void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`,
   `#version 300 es
   precision highp float;
   uniform highp sampler2D mask;
   out vec4 color;
   ${combinedGLSL.frontlineResistance}
   void main(){
     vec3 l=texelFetch(mask,ivec2(32),0).rgb;
     float low=cf_frontlineResistance_stage_grid(0.,0.,0.,1.,0.,0.,0.,l.g,0.);
     float high=cf_frontlineResistance_stage_grid(1200.,0.,0.,1.,0.,0.,0.,l.g,0.);
     float allLines=cf_frontlineResistance_stage_grid(1200.,0.,0.,1.,0.,0.,l.r,l.g,l.b);
     color=gl_FragCoord.x<1.?vec4(l,1.):vec4(low,high,allLines,1.);
   }`)
   function sample(){
    const tex=lines.resistanceTexture(camera,state,null,65,65)
    gl.bindVertexArray(null)
    gl.useProgram(p)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.uniform1i(gl.getUniformLocation(p,'mask'),3)
    gl.drawArrays(gl.TRIANGLES,0,3)
    const a=new Uint8Array(8)
    gl.readPixels(0,0,2,1,gl.RGBA,gl.UNSIGNED_BYTE,a)
    if(gl.getError())throw Error('Invalid GL state')
    return [...a]
   }
   const full=sample()
   install(lines.waterTiles,5)
   const narrow=sample()
   for(const m of [lines.waterTiles,lines.divideTiles,lines.trafficTiles])m.visibleTiles=()=>[]
   const empty=sample()
   lines.dispose()
   if(gl.isContextLost())throw Error('Lost shared context')
   return {full,narrow,empty}
  })
  const {full,narrow,empty}=result
  assert.ok(full[0]>narrow[0]&&narrow[0]>0,JSON.stringify(result))
  assert.ok(full[1]>0&&full[2]>0&&full[4]<full[5]&&full[6]<full[5],JSON.stringify(result))
  assert.deepEqual(empty.slice(0,3),[0,0,0])
 }finally{await browser.close()}
})
