import { blendLimits,defaultBlend } from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';
import { overlayFields,overlayDisabled,type PanelCommand,type ViewerSnapshot } from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {controls} from '../contracts/viewer-controls.js';

type Key=keyof typeof overlayFields;
const sections:[string,Key[]][]=[
 ['地表配色',['heightOverlay','landscapeOverlay','populationOverlay','buildingOverlay','economyOverlay','ethnicityOverlay']],
 ['水文与交通',['waterOverlay','dividesOverlay','trafficOverlay']],
 ['政权、区域与标注',['regionFill','borders','cities','eventsOverlay']],
];

export function createBlendControls(panel:HTMLElement,run:(command:PanelCommand)=>void){
 const top=document.createElement('div');
 top.className='blend-heading';
 const hint=document.createElement('span');
 hint.textContent='拖动即开启，点击数值复位';
 const reset=document.createElement('button');
 reset.type='button';
 reset.textContent='全部复位';
 reset.title='恢复全部系数，保留图层开关';
 reset.onclick=()=>void run({kind:'blend',value:defaultBlend});
 top.append(hint,reset);
 panel.append(top);
 const rows:Array<(s:ViewerSnapshot)=>void>=[];
 for(const [title,keys] of sections){
  const section=document.createElement('section');
  section.className='blend-section';
  const heading=document.createElement('div');
  heading.className='layer-group-head';
  const limit=blendLimits[overlayFields[keys[0]]];
  heading.textContent=title;
  const range=document.createElement('span');
  range.textContent=limit===1?'不透明度　0 – 100%':'强度　0 – 2×';
  heading.append(range);
  section.append(heading);
  for(const key of keys){
   const field=overlayFields[key];
   const name=controls.find(c=>c.key===key)!.label;
   const row=document.createElement('div');
   row.className='blend-row';
   const label=document.createElement('label'),toggle=document.createElement('input');
   toggle.type='checkbox';
   toggle.onchange=()=>run({kind:'setting',key,value:toggle.checked} as PanelCommand);
   label.append(toggle,name);
   const slider=document.createElement('input');
   slider.type='range';
   slider.min='0';
   slider.max=String(limit);
   slider.step='0.01';
   slider.setAttribute('aria-label',name+(limit===1?'不透明度':'叠加系数'));
   function paint(gain:number){
    const formatted=limit===1?Math.round(gain*100)+'%':gain.toFixed(2)+'×';
    slider.style.setProperty('--amount',100*gain/limit+'%');
    slider.setAttribute('aria-valuetext',formatted);
    number.textContent=formatted;
    number.setAttribute('aria-label','复位'+name+'，当前 '+formatted);
    number.classList.toggle('changed',gain!==1);
   }
   slider.oninput=()=>{
    const value=slider.valueAsNumber;
    paint(value);
    void run({kind:'blend',value:{[field]:value},enable:!toggle.checked&&value>0?field:undefined});
   };
   const number=document.createElement('button');
   number.type='button';
   number.title='复位'+name;
   number.onclick=()=>void run({kind:'blend',value:{[field]:1}});
   row.append(label,slider,number);
   section.append(row);
   rows.push(s=>{
    const gain=s.blend?.[field]??1;
    toggle.checked=s.settings[key];
    toggle.disabled=slider.disabled=overlayDisabled(key,s);
    row.classList.toggle('muted',!toggle.checked);
    if(slider.matches(':active'))return;
    if(slider.valueAsNumber!==gain)slider.value=String(gain);
    paint(gain);
   });
  }
  panel.append(section);
 }
 return (s:ViewerSnapshot)=>{for(const sync of rows)sync(s);};
}
