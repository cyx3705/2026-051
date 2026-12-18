import {createNomosMap,normalizeTone,paperLightness} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {proofs} from './map-styles.js';

const area=document.querySelector<HTMLSelectElement>('#area')!;
const projection=document.querySelector<HTMLSelectElement>('#projection')!;
const message=document.querySelector('output')!;
const paper=document.querySelector<HTMLInputElement>('#paper')!;
const level=document.querySelector('#level')!;
const params=new URLSearchParams(location.search);
const year=document.querySelector<HTMLInputElement>('#year')!;
const polities=document.querySelector<HTMLInputElement>('#polities')!;
const language=document.querySelector<HTMLSelectElement>('#polityLanguage')!;
language.value=params.get('polityLanguage')==='zh'?'zh':'en';
const regions=document.querySelector<HTMLInputElement>('#regions')!;
if(params.get('year'))year.value=params.get('year')!;
polities.checked=params.get('polities')!=='0';
regions.checked=params.get('regions')!=='0';
const date=()=>year.validity.valid&&year.valueAsNumber<2000?String(year.valueAsNumber).padStart(4,'0')+'-01-01':null;
const boundaries=()=>({regionFill:polities.checked,borders:regions.checked});
if(params.get('projection')==='globe')projection.value='globe';
const sun=document.querySelector<HTMLInputElement>('#sun')!;
const degrees=document.querySelector('#degrees')!;
if(params.get('sun'))sun.value=params.get('sun')!;
if(params.get('projection')==='solar')projection.value='solar';
function showSun(){
  sun.parentElement!.hidden=projection.value!=='solar';
  degrees.textContent=sun.value+'°';
}
sun.oninput=showSun;
const param=params.get('paper');
const tone=(key:string)=>normalizeTone(params.has(key)?Number(params.get(key)):1);
paper.valueAsNumber=paperLightness(param?Number(param):undefined);
function showLevel(){level.textContent=paper.valueAsNumber.toFixed(2);}
showLevel();
paper.oninput=showLevel;
const dialog=document.querySelector('dialog')!;
const sheetPreview=dialog.querySelector('img')!;
const action=dialog.querySelector('a')!;
dialog.onclose=()=>{
  if(sheetPreview.src)URL.revokeObjectURL(sheetPreview.src);
  sheetPreview.removeAttribute('src');
};
dialog.querySelector('button')!.onclick=()=>dialog.close();
const width=1200,height=680;
const save=document.querySelector<HTMLButtonElement>('#save')!;
const cards=proofs.map(({id,code,name,description})=>{
  const article=document.createElement('article');
  const preview=document.createElement('button');
  preview.className='preview';
  preview.setAttribute('aria-label','放大'+name);
  const image=document.createElement('canvas');
  image.width=width;
  image.height=height;
  preview.append(image);
  const caption=document.createElement('div');
  caption.className='caption';
  const letter=document.createElement('b'),title=document.createElement('h2');
  const note=document.createElement('span'),link=document.createElement('a');
  letter.textContent=code;
  title.textContent=name;
  note.textContent=description;
  link.href='/?style='+id;
  link.textContent='主地图试用 ↗';
  caption.append(letter,title,note,link);
  article.append(preview,caption);
  document.getElementById('proofs')!.append(article);
  preview.onclick=()=>{
    image.toBlob(blob=>{
      if(!blob||dialog.open)return;
      sheetPreview.src=URL.createObjectURL(blob);
      sheetPreview.alt=name+'高清样图';
      sheetPreview.hidden=false;
      dialog.querySelector('h2')!.textContent=name;
      action.href=link.href;
      action.removeAttribute('download');
      action.textContent='在主地图试用 ↗';
      dialog.showModal();
    });
  };
  return {id,preview,image,link};
});

save.onclick=()=>{
  const sheet=document.createElement('canvas');
  const gap=32,header=116,caption=80;
  sheet.width=width*2+3*gap;
  sheet.height=header+2*(height+caption)+gap;
  const ctx=sheet.getContext('2d')!;
  ctx.fillStyle='#f6f5ee';
  ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.fillStyle='#213733';
  ctx.font='bold 43px Georgia, SimSun, serif';
  ctx.fillText('NOMOS   /   图面风格选样',gap,72);
  ctx.textAlign='right';
  ctx.font='30px SimSun, serif';
  const site=area.selectedOptions[0].text+'　·　'+(date()?.slice(0,4)??'现代');
  const light=projection.value==='solar'?' '+degrees.textContent:'';
  ctx.fillText(site+'　·　'+projection.selectedOptions[0].text+light+'　·　纸面明度 '+level.textContent,sheet.width-gap,70);
  ctx.textAlign='left';
  for(const [i,{image}] of cards.entries()){
    const x=gap+i%2*(width+gap),y=header+Math.floor(i/2)*(height+caption+gap);
    ctx.drawImage(image,x,y);
    ctx.fillStyle='#fffef9';
    ctx.fillRect(x,y+height,width,caption);
    ctx.fillStyle='#94452d';
    ctx.font='bold 30px Georgia, SimSun, serif';
    ctx.fillText(proofs[i].code,x+20,y+height+51);
    ctx.fillStyle='#213733';
    ctx.font='bold 34px SimSun, serif';
    ctx.fillText(proofs[i].name,x+107,y+height+52);
    ctx.font='25px Microsoft YaHei, sans-serif';
    ctx.fillText(proofs[i].description,x+312,y+height+50);
  }
  const name='Nomos-'+site+'-'+projection.value+'.png';
  sheet.toBlob(blob=>{
    if(!blob){message.textContent='无法生成选样图';return;}
    if(dialog.open)return;
    sheetPreview.alt='四版同视角高清选样图';
    sheetPreview.hidden=false;
    sheetPreview.src=URL.createObjectURL(blob);
    dialog.querySelector('h2')!.textContent='高清选样图';
    action.href=sheetPreview.src;
    action.download=name;
    action.textContent='下载 PNG';
    dialog.showModal();
  });
};

const mapReady=createNomosMap(document.getElementById('engine')!,{
  hostUrl:location.origin,workerBaseUrl:location.origin+'/',deterministic:true,interactive:false,
  initialView:{projection:projection.value==='flat'?'flat':'globe',
    globeLighting:projection.value==='solar'?'solar':'studio',sunLon:sun.valueAsNumber,
    saturation:tone('saturation'),contrast:tone('contrast'),
    historyDate:date(),layers:{height:true,landscape:true,...boundaries(),water:true,cities:true}}
}).then(map=>{
  map.prepareFrame(frame=>{frame.completeCityLabels=true;});
  return map;
});
const sites=[[12.1,45.4,1840],[121.5,33.2,2450],[1.2,50.5,1390],[14.7,52.35,990],[14.59,47.46,195],
  [-.12,39.47,575],[10,43,7800],[12.82,46.47,560]];
const siteId=params.get('area');
if(siteId&&[...area.options].some(o=>o.value===siteId))area.value=siteId;
let revision=0,busy=false;
async function render(){
  showSun();
  revision++;
  save.disabled=true;
  for(const {preview,image} of cards){
    preview.disabled=true;
    image.getContext('2d')!.clearRect(0,0,width,height);
  }
  if(busy)return;
  busy=true;
  // A single renderer owns the GPU and reuses the same export canvas.
  for(;;){
    const version=revision;
    const [lon,lat,scale]=sites[area.selectedIndex],r=6378137;
    const camera={x:r*lon*Math.PI/180,y:r*Math.asinh(Math.tan(lat*Math.PI/180)),scale};
    const mode=projection.value==='flat'?'flat':'globe';
    const solar=projection.value==='solar',sunLon=sun.valueAsNumber;
    const lightness=paper.valueAsNumber;
    const polityLanguage=language.value==='zh'?'zh':'en';
    try{
      const map=await mapReady;
      if(!map.renderer.gpu)throw Error('需要 WebGL2 支持');
      for(const [i,{id,preview,image,link}] of cards.entries()){
        message.textContent='正在绘制 '+(i+1)+' / '+cards.length;
        const frame=await map.renderFrame({width,height,camera,projection:mode,mapStyle:id,paperLightness:lightness,
          historyDate:date(),layers:boundaries(),polityLanguage,globeLighting:solar?'solar':'studio',sunLon});
        if(revision!==version)break;
        link.href='/?style='+id+'&paper='+lightness+'&saturation='+tone('saturation')+'&contrast='+tone('contrast')+
          '&polityLanguage='+polityLanguage+(solar?'&sun='+sunLon:'');
        image.getContext('2d')!.drawImage(frame,0,0);
        preview.disabled=false;
      }
      if(revision===version){
        message.textContent='已完成四版渲染';
        save.disabled=false;
      }
    }catch(error){
      message.textContent='绘制失败 · '+(error as Error).message;
      console.error(error);
    }
    if(revision===version)break;
  }
  busy=false;
}
language.onchange=year.onchange=regions.onchange=polities.onchange=area.onchange=projection.onchange=paper.onchange=sun.onchange=()=>void render();
void render();
