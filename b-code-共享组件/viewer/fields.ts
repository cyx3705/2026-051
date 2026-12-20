import {createHostMap,gridCell,gridSize,renderFields,type FieldTile,type ScalarField,type FieldWindow} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {createFieldAccelerator,prepareWebGLPrograms} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

const el=(id:string)=>document.getElementById(id)!;
const input=(id:string)=>el(id) as HTMLInputElement;
const place=el('place') as HTMLSelectElement;
const canvas=el('map') as HTMLCanvasElement;
const {width,height}=canvas;
const places=[[139.74,35.56],[121.28,31.25],[13.405,52.52],[11.52,47.55],[113.58,22.71]];
const map=createHostMap(location.origin);
const F=map.fields, slope=F.ops.slope(F.height);
const gpu=createFieldAccelerator();
// Display the numeric query result without constructing an RGBA image on the CPU.
async function createDisplay(){
  const gl=canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false,failIfMajorPerformanceCaveat:true});
  if(!gl)throw Error('场预览需要硬件 WebGL2');
  const programs=prepareWebGLPrograms(gl);
  const program=programs.link(`#version 300 es
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`,`#version 300 es
    precision highp float;
    uniform highp sampler2D values,coast,coverage;
    uniform bool slope;
    out vec4 color;
    const vec3 palette[5]=vec3[5](vec3(18,43,56),vec3(23,99,106),vec3(64,185,148),vec3(250,230,154),vec3(255,135,74));
    void main(){
      ivec2 p=ivec2(gl_FragCoord.xy);
      p.y=textureSize(values,0).y-1-p.y;
      vec3 rgb;
      if(texelFetch(coast,p,0).r<0.)rgb=vec3(8,26,42);
      else if(texelFetch(coverage,p,0).r==0.)rgb=vec3(72,77,83);
      else{
        float v=max(0.,texelFetch(values,p,0).r);
        float t=slope?sqrt(v*100./60.):log(1.+v)/log(20001.);
        float k=floor(clamp(t,0.,1.)*511.+.5)*(4./511.);
        int i=min(3,int(k));
        rgb=mix(palette[i],palette[i+1],k-float(i));
      }
      color=vec4(rgb/255.,1.);
    }`);
  await programs.ready();
  gl.useProgram(program);
  gl.disable(gl.DITHER);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
  const slopeMode=gl.getUniformLocation(program,'slope');
  for(const [i,name] of ['values','coast','coverage'].entries()){
    gl.uniform1i(gl.getUniformLocation(program,name),i);
    gl.activeTexture(gl.TEXTURE0+i);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D,1,i===2?gl.R8:gl.R32F,width,height);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  }
  return (tile:FieldTile,sea:FieldTile,slope:boolean)=>{
    if(gl.isContextLost())throw Error('场预览 GPU 上下文丢失');
    for(const [i,data] of [tile.values,sea.values,tile.coverage].entries()){
      gl.activeTexture(gl.TEXTURE0+i);
      const bytes=data instanceof Uint8Array;
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,gl.RED,bytes?gl.UNSIGNED_BYTE:gl.FLOAT,
        bytes?data:new Float32Array(data));
    }
    gl.uniform1i(slopeMode,Number(slope));
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}
let display:Awaited<ReturnType<typeof createDisplay>>|undefined;
let mode=0, tiles:FieldTile[]|undefined, pointer=[width/2,height/2], active:AbortController|undefined;
const verify=el('verify') as HTMLButtonElement;
let current:{result:ScalarField,window:FieldWindow}|undefined;
let kmFraction=0;
new ResizeObserver(()=>{el('bar').style.width=(kmFraction*canvas.clientWidth)+'px';}).observe(canvas);
const unit=()=>['加权值','人/km²','%'][mode];
const multiplier=()=>mode===2?100:1;
function probe(){
  if(!tiles)return;
  const tile=tiles[mode], [x,y]=pointer,i=y*width+x, step=gridSize(tile.level).degrees;
  const value=tile.values[i]*multiplier();
  el('read').textContent=tile.coverage[i] ? value.toLocaleString('zh-CN',{maximumFractionDigits:2})+' '+unit()+
    (tile.coverage[i]===3?' · 部分覆盖':'') : '无观测';
  el('stamp').textContent=((tile.x+x+.5)*step-180).toFixed(3)+'° E   '+(90-(tile.y+y+.5)*step).toFixed(3)+'° N';
}
function draw(){
  if(!tiles)return;
  const density=mode!==2, max=density?20000:60;
  display!(tiles[mode],tiles[3],!density);
  el('high').textContent=max.toLocaleString('zh-CN')+'+ '+unit();
  el('legendText').textContent=(density?'对数色标，生成场与人口密度共用范围。':'平方根色标，坡度为高差与水平距离之比。')+
    '深蓝为海域，灰色为缺测。移动指针可读格值。';
  probe();
}
function params(){
  const sigma=Number(input('sigma').value),weight=Number(input('weight').value);
  el('sigmaVal').textContent=sigma+' km';
  el('weightVal').textContent=String(weight);
  el('math').textContent=(sigma?'Gσ(P)':'P')+(weight?' / (1 + '+weight+' |∇H|)':'');
  return {sigma,weight};
}
async function update(){
  active?.abort();
  const {signal}=active=new AbortController();
  verify.hidden=true;
  el('error').textContent='';
  const {sigma,weight}=params(), level=Number(input('level').value);
  const [lon,lat]=places[place.selectedIndex], centre=gridCell(lon,lat,level);
  const x=centre.x-width/2, y=centre.y-height/2;
  const dy=6371.0088*gridSize(level).degrees*Math.PI/180, dx=dy*Math.cos(lat*Math.PI/180);
  el('msg').className='';
  el('msg').textContent='正在计算…';
  const before=performance.now(),passes=gpu?.passes??0;
  try{
    display??=await createDisplay();
    signal.throwIfAborted();
    const pop=sigma?F.combined.populationDensity.gaussianBlur(sigma*1000):F.combined.populationDensity;
    const result=pop.divide(slope.multiply(weight).add(1));
    const next=await renderFields([result,F.combined.populationDensity,slope,F.coast],{level,x,y,width,height,signal,accelerator:gpu});
    signal.throwIfAborted();
    tiles=next;
    const km=dx*width>180?50:dx*width>85?20:10;
    el('scale').firstChild!.textContent=km+' km';
    canvas.style.aspectRatio=String(width*dx/(height*dy));
    canvas.style.height='auto';
    kmFraction=km/(width*dx);
    el('bar').style.width=(kmFraction*canvas.clientWidth)+'px';
    el('precision').textContent='中心格距约 '+Math.round(dx*1000)+' × '+Math.round(dy*1000)+' 米。高程细分采用双线性插值。';
    el('backend').textContent=(gpu && gpu.passes>passes?'WebGL2 平滑 · Float32':'CPU 求值 · Float64')+' · GPU 着色';
    current={result,window:{level,x,y,width,height,signal}};
    verify.hidden=!gpu || gpu.passes===passes;
    verify.disabled=false;
    el('msg').textContent=place.selectedOptions[0].text+'　'+width+' × '+height+'　'+Math.round(performance.now()-before)+' ms';
    draw();
  }catch(error){
    if(signal.aborted)return;
    el('msg').className='error';
    el('msg').textContent=String(error);
  }
}
verify.onclick=async()=>{
  if(!current || !tiles)return;
  const {result,window}=current, tile=tiles[0];
  verify.disabled=true;
  try{
    const cpu=await result.render(window);
    let worst=0, peak=0, missing=0;
    for(let i=0;i<cpu.values.length;i++){
      if(cpu.coverage[i]!==tile.coverage[i])missing++;
      else if(cpu.coverage[i]){
        worst=Math.max(worst,Math.abs(cpu.values[i]-tile.values[i]));
        peak=Math.max(peak,Math.abs(cpu.values[i]));
      }
    }
    el('error').textContent='最大绝对误差 '+worst.toPrecision(3)+'，占峰值的 '+
      (peak?worst/peak:0).toExponential(2)+'。覆盖标记差异 '+missing+' 格。';
  }catch(e){if(!window.signal?.aborted)el('error').textContent=String(e);}
  finally{verify.disabled=false;}
};
document.querySelectorAll('nav button').forEach((btn,i,buttons)=>btn.addEventListener('click',()=>{
  mode=i;
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
  draw();
}));
canvas.addEventListener('pointermove',e=>{
  const b=canvas.getBoundingClientRect();
  pointer=[Math.min(width-1,Math.max(0,Math.floor((e.clientX-b.left)/b.width*width))),
    Math.min(height-1,Math.max(0,Math.floor((e.clientY-b.top)/b.height*height)))];
  probe();
});
let pending:number;
for(const id of ['sigma','weight','place','level'])el(id).addEventListener('input',()=>{
  params();
  active?.abort();
  clearTimeout(pending);
  pending=window.setTimeout(update,135);
});
el('reset').onclick=()=>{
  clearTimeout(pending);
  place.selectedIndex=0;
  input('level').value='0';
  input('sigma').value='4';
  input('weight').value='24';
  document.querySelector('nav button')!.dispatchEvent(new Event('click'));
  void update();
};
void update();
