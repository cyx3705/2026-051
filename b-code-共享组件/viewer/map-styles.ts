import type {MapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';
import type {ViewerSettings} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
export const proofs: {id:MapStyle;code:string;name:string;description:string;colors:string[]}[]=[
 {id:'atlas',code:'A',name:'晴蓝图册',description:'草绿平原、分层蓝海与蓝灰地名',colors:['#ccc8ad','#a3b58c','#6daaca','#456682']},
 {id:'etching',code:'B',name:'铜版海图',description:'暖白纸、海岸排线与棕墨等高纹',colors:['#e2dcd1','#b39165','#89a9a2','#704532']},
 {id:'jade',code:'C',name:'青绿山水',description:'青碧山脊、浅绿平原与松石色海面',colors:['#bac6ac','#74aea1','#397869','#20544d']},
 {id:'natural',code:'原版',name:'写实地球',description:'保留原有材质、日照和地形阴影',colors:['#7fa364','#c7b77f','#346576','#162e42']},
];

export function stylePicker(panel:HTMLElement,change:(id:MapStyle)=>void){
 const items=proofs.map(({id,name,description,colors})=>{
  const button=document.createElement('button');
  button.type='button';
  button.className='style-sample';
  const swatch=document.createElement('span');
  swatch.setAttribute('aria-hidden','true');
  for(const color of colors){
   const bar=document.createElement('i');
   bar.style.backgroundColor=color;
   swatch.append(bar);
  }
  const title=document.createElement('strong'),note=document.createElement('small');
  title.textContent=name;
  note.textContent=description;
  button.append(swatch,title,note);
  button.onclick=()=>change(id);
  panel.append(button);
  return {button,id};
 });
 const tip=document.createElement('div');
 tip.className='style-note';
 tip.textContent='纸面明度向左加深，向右提亮。球面下可在「球体与视图」切换真实晨昏、调整太阳经度和大气光晕。';
 const compare=document.createElement('a');
 compare.href='/styles.html';
 compare.target='_blank';
 compare.rel='noopener';
 compare.className='style-compare';
 compare.textContent='四版同屏对比 ↗';
 panel.append(tip,compare);
 return ({mapStyle:style,polityLanguage,paperLightness:lightness,saturation,contrast,projection,globeLighting,sunLon,regionYear,regionFill,borders}:ViewerSettings)=>{
  compare.href='/styles.html?paper='+lightness+'&saturation='+saturation+'&contrast='+contrast+
    '&polityLanguage='+polityLanguage+'&year='+regionYear+'&polities='+Number(regionFill)+'&regions='+Number(borders)+
    (projection==='globe'?(globeLighting==='solar'?'&projection=solar&sun='+sunLon:'&projection=globe'):'');
  for(const {button,id} of items)button.setAttribute('aria-pressed',String(id===style));
 };
}
