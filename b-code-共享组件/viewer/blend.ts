import {createNomosMap, type MapLayerFlags} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';

const element=(id:string)=>document.getElementById(id)!;
const select=(id:string)=>element(id) as HTMLSelectElement;
const status=element('status'), details=element('details'), check=element('check') as HTMLButtonElement;
const slider=element('slider') as HTMLInputElement;
slider.oninput=()=>element('compare').style.setProperty('--cut',slider.value+'%');
const ctx=(id:string)=>(element(id) as HTMLCanvasElement).getContext('2d',{willReadFrequently:true})!;
const base=ctx('base'), joint=ctx('joint');
const {width,height}=joint.canvas;
const places=[[10.2,46.4,1510],[120.25,31.25,740],[-84.4,43.7,1620],[-73.8,42.8,1900]];
const labels={height:'高度',landscape:'景观',population:'人口',building:'建筑',economy:'经济',ethnicity:'民族',
  regionFill:'政权场',water:'水系',divides:'分水岭',traffic:'交通',borders:'区域场',cities:'城市',events:'事件'};
const inputs=Object.entries(labels).map(([key,name])=>{
  const label=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';
  box.checked=!['cities','events','divides','traffic'].includes(key);
  label.append(box,name);
  element('choices').append(label);
  return {key,name,box};
});
const reference=Object.fromEntries(inputs.map(({key})=>[key,key==='height'||key==='landscape']));
const mapReady=createNomosMap(element('engine'),{
  deterministic:true,interactive:false,hostUrl:location.origin,workerBaseUrl:location.origin+'/',
  initialView:{projection:'flat',layers:reference}
});
let revision=0, renderedView='', running=false;
const pixels=(context:CanvasRenderingContext2D)=>context.getImageData(0,0,width,height).data;
function difference(a:Uint8ClampedArray,b:Uint8ClampedArray){
  let n=0;
  for(let i=0;i<a.length;i+=4){
    if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>=3)n++;
  }
  return (100*n/(width*height)).toFixed(2)+'%';
}
async function draw(version:number,measure:boolean){
  const map=await mapReady;
  if(!map.renderer.gpu)throw Error('当前浏览器未能启动 WebGL2');
  const site=select('place').selectedIndex;
  const projection=select('proj').value==='flat'?'flat':'globe';
  const view=site+projection;
  const [lon,lat,scale]=places[site], r=6378137;
  const camera={x:r*lon*Math.PI/180,y:r*Math.asinh(Math.tan(lat*Math.PI/180)),scale};
  const layers:MapLayerFlags=Object.fromEntries(inputs.map(({key,box})=>[key,box.checked]));
  const render=(layers:MapLayerFlags)=>map.renderFrame({camera,projection,width,height,layers});
  if(renderedView!==view){
    status.textContent='正在绘制高度与景观…';
    const frame=await render(reference);
    if(version!==revision)return;
    base.drawImage(frame,0,0);
    joint.drawImage(frame,0,0);
    renderedView=view;
  }
  const active=inputs.filter(({box})=>box.checked);
  if(!measure){
    status.textContent='正在合成所选图层…';
    const frame=await render(layers);
    if(version!==revision)return;
    joint.drawImage(frame,0,0);
    status.textContent='已合成 '+active.length+' 层';
    return;
  }
  const full=pixels(joint);
  status.textContent='正在复核完整画面…';
  const repeated=await render(layers);
  if(version!==revision)return;
  const noise=difference(full,pixels(repeated.getContext('2d')!));
  details.textContent='移除单层后的变化像素占比（任一色道相差至少 3 / 255）\n原图重绘　'+noise;
  for(const {key,name} of active){
    status.textContent='正在检查'+name+'…';
    const frame=await render({...layers,[key]:false});
    if(version!==revision)return;
    const change=difference(full,pixels(frame.getContext('2d')!));
    details.textContent+='\n'+name+'　'+change+(change==='0.00%'?'　当前视野无明显变化':'');
  }
  status.textContent='已检查 '+active.length+' 层';
}
// renderFrame reuses the same surface and GPU state. Serialize changes and
// skip intermediate selections if another request arrives during a tile load.
async function update(measure=false){
  ++revision;
  details.textContent='依次移除一个场，测量画面中有多少像素随它改变。';
  check.disabled=true;
  if(running)return;
  running=true;
  for(;;){
    const version=revision;
    try{
      await draw(version,measure);
      if(version===revision)check.disabled=!inputs.some(({box})=>box.checked);
    }catch(error){
      status.textContent='绘制失败 · '+(error as Error).message;
      console.error(error);
    }
    if(version===revision)break;
    measure=false;
  }
  running=false;
}
for(const control of document.querySelectorAll('aside select, aside input'))control.addEventListener('change',()=>void update());
check.onclick=()=>void update(true);
void update();
