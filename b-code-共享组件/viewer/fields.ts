import {createHostMap,gridCell,gridSize,renderFields,type FieldTile,type ScalarField,type FieldWindow} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import {createFieldAccelerator} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

const el=(id:string)=>document.getElementById(id)!;
const input=(id:string)=>el(id) as HTMLInputElement;
const place=el('place') as HTMLSelectElement;
const canvas=el('map') as HTMLCanvasElement, ctx=canvas.getContext('2d')!;
const {width,height}=canvas;
const places=[[139.74,35.56],[121.28,31.25],[13.405,52.52],[11.52,47.55],[113.58,22.71]];
const map=createHostMap(location.origin);
const F=map.fields, slope=F.height.gradient().magnitude();
const gpu=createFieldAccelerator();
const palette=[[18,43,56],[23,99,106],[64,185,148],[250,230,154],[255,135,74]];
const ramp=(x:number)=>{
  const p=Math.min(4,Math.max(0,x*4)),i=Math.min(3,Math.floor(p));
  return palette[i].map((v,c)=>v+(palette[i+1][c]-v)*(p-i));
};
const colours=Array.from({length:512},(_,i)=>ramp(i/511));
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
  const tile=tiles[mode], coast=tiles[3], image=ctx.createImageData(width,height);
  const density=mode!==2, max=density?20000:60;
  for(let i=0;i<width*height;i++){
    const v=tile.values[i]*multiplier();
    const t=density ? Math.log1p(v)/Math.log1p(max) : Math.sqrt(v/max);
    const colour=coast.values[i]<0 ? [8,26,42] : !tile.coverage[i] ? [72,77,83] :
      colours[Math.round(Math.max(0,Math.min(1,t))*511)];
    for(let k=0;k<3;k++)image.data[i*4+k]=colour[k];
    image.data[i*4+3]=255;
  }
  ctx.putImageData(image,0,0);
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
    const pop=sigma?F.populationDensity.gaussianBlur(sigma*1000):F.populationDensity;
    const result=pop.divide(slope.multiply(weight).add(1));
    const next=await renderFields([result,F.populationDensity,slope,F.coast],{level,x,y,width,height,signal,accelerator:gpu});
    signal.throwIfAborted();
    tiles=next;
    const km=dx*width>180?50:dx*width>85?20:10;
    el('scale').firstChild!.textContent=km+' km';
    canvas.style.aspectRatio=String(width*dx/(height*dy));
    canvas.style.height='auto';
    kmFraction=km/(width*dx);
    el('bar').style.width=(kmFraction*canvas.clientWidth)+'px';
    el('precision').textContent='中心格距约 '+Math.round(dx*1000)+' × '+Math.round(dy*1000)+' 米。高程细分采用双线性插值。';
    el('backend').textContent=gpu && gpu.passes>passes?'WebGL2 平滑 · Float32':'CPU · Float64';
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
