import {PANEL_CHANNEL,PANEL_VERSION} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {ExtensionContext} from './extensions.js';

export function mount({render,signal}:ExtensionContext){
 if(render)return;
 const handles:HTMLElement[]=[];
 const shell=document.getElementById('controlWindow')!;
 function clamp(){const gap=12;shell.style.width=Math.min(shell.offsetWidth,innerWidth-gap*2)+'px';shell.style.height=Math.min(shell.offsetHeight,innerHeight-gap*2)+'px';const r=shell.getBoundingClientRect();shell.style.left=Math.max(gap,Math.min(innerWidth-r.width-gap,r.left))+'px';shell.style.top=Math.max(gap,Math.min(innerHeight-r.height-gap,r.top))+'px';}
 // Eight handles resize from the grabbed edge, keeping the opposite edge fixed.
 let resizing=false;
 for(const edge of ['n','s','e','w','ne','nw','se','sw']){
  const handle=document.createElement('div');handle.className='resize-handle resize-'+edge;handle.setAttribute('aria-label','调整控制面板'+edge+'边界');shell.append(handle);handles.push(handle);
  let start:{x:number;y:number;left:number;top:number;right:number;bottom:number}|null=null;
  handle.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const r=shell.getBoundingClientRect();start={x:e.clientX,y:e.clientY,left:r.left,top:r.top,right:r.right,bottom:r.bottom};resizing=true;shell.classList.add('resizing');handle.setPointerCapture(e.pointerId);});
  handle.addEventListener('pointermove',e=>{
   if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y,minW=Math.min(320,innerWidth-24),minH=Math.min(240,innerHeight-24);
   let {left,top,right,bottom}=start;
   if(edge.includes('w'))left=Math.max(12,Math.min(right-minW,left+dx));
   if(edge.includes('e'))right=Math.min(innerWidth-12,Math.max(left+minW,right+dx));
   if(edge.includes('n'))top=Math.max(12,Math.min(bottom-minH,top+dy));
   if(edge.includes('s'))bottom=Math.min(innerHeight-12,Math.max(top+minH,bottom+dy));
   Object.assign(shell.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
  });
  const finish=()=>{start=null;resizing=false;shell.classList.remove('resizing');};
  handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);handle.addEventListener('lostpointercapture',finish);
 }
 window.addEventListener('resize',()=>{if(!shell.hidden)clamp();},{signal});

 window.addEventListener('message',e=>{
  const frame=shell.querySelector('iframe');
  if(!frame||e.origin!==location.origin||e.source!==frame.contentWindow)return;
  const m=e.data;
  if(m?.channel!==PANEL_CHANNEL||m.version!==PANEL_VERSION)return;
  if(m.type==='move'&&!shell.hidden&&!resizing&&Number.isFinite(m.dx)&&Number.isFinite(m.dy)){const r=shell.getBoundingClientRect();shell.style.left=r.left+Math.max(-innerWidth,Math.min(innerWidth,m.dx))+'px';shell.style.top=r.top+Math.max(-innerHeight,Math.min(innerHeight,m.dy))+'px';clamp();}
 },{signal});
 const observer=new MutationObserver(()=>{if(!shell.hidden)clamp();});
 observer.observe(shell,{attributes:true,attributeFilter:['hidden']});
 if(!shell.hidden)clamp();
 signal.addEventListener('abort',()=>{
  observer.disconnect();
  for(const handle of handles)handle.remove();
  shell.classList.remove('resizing');
 },{once:true});
}
