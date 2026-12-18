import {createCornerHud} from '../../map/map-hud.js';
import type {ExtensionContext} from '../extensions.js';
export function mount({map,render,signal,snapshot,pauseTimeline,execute}:ExtensionContext){
 if(render)return;
 const {state,camera,globe}=map.renderer;
 const canvas=document.getElementById('cornerHud') as HTMLCanvasElement;
 const year=document.getElementById('jumpMapYear') as HTMLButtonElement;
 const $=(id:string)=>document.getElementById(id)!;
 const yearTrigger=year;
 const button=$('openControl');
 button.textContent='';
 button.removeAttribute('style');
 const form=document.querySelector<HTMLFormElement>('#mapYearJump')!;
 const input=form.querySelector('input')!,submit=form.querySelector('button')!;
 const error=$('mapYearError');
 yearTrigger.onclick=()=>{
  const {minYear,maxYear}=snapshot().historicalRegions!;
  input.min=String(minYear);input.max=String(maxYear);input.value=String(state.regionYear);
  $('mapYearRange').textContent=`公元 ${minYear}–${maxYear} 年`;
  error.textContent='';
  const rect=yearTrigger.getBoundingClientRect();
  form.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-216))}px`;
  form.style.top=`${rect.bottom+6}px`;
  form.showPopover();
  input.focus();input.select();
 };
 form.addEventListener('toggle',()=>yearTrigger.setAttribute('aria-expanded',String(form.matches(':popover-open'))),{signal});
 form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled||!form.reportValidity())return;
  const year=input.valueAsNumber;
  error.textContent='';
  submit.disabled=true;
  try{
   pauseTimeline();
   await execute({kind:'setting',key:'regionYear',value:year});
   form.hidePopover();
  }catch(cause){error.textContent=(cause as Error).message;}
  finally{submit.disabled=false;}
 };
 signal.addEventListener('abort',()=>{
  yearTrigger.onclick=form.onsubmit=null;
  if(form.matches(':popover-open'))form.hidePopover();
  button.textContent='控制面板';
  button.style.cssText='position:fixed;top:16px;left:20px;width:auto;height:auto;padding:8px 12px;background:#f6f4ed;color:#252525;border-radius:6px;cursor:pointer';
 },{once:true});
 const logo=new Image();
 const hud=createCornerHud(canvas,document.getElementById('openControl')!,year,logo);
 logo.onload=()=>map.invalidate();logo.src='/logo.svg';
 canvas.style.removeProperty('display');
 canvas.hidden=false;
 const remove=map.on('frame',()=>{
  hud(state.width,(document.getElementById('map') as HTMLCanvasElement).width,
  camera,state.projection==='globe'?globe.lat:undefined,state.regionYear,0,state.historyDate??undefined);
 });
 signal.addEventListener('abort',()=>{remove();logo.onload=null;canvas.hidden=year.hidden=true;canvas.style.display='none';},{once:true});
 return {refresh(){year.disabled=!!snapshot().timelineLocked;}};
}
