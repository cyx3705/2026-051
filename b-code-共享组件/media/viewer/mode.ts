import type {NomosModeContext} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/mode-plugin.js';
import css from './mode.css';
import {countryAt} from './country-at.js';
import {EARTH_R,wrapLon} from '../../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
export type {NomosModeContext};
export function mountPanel(ctx:NomosModeContext,html:string){
 const {map,apiBase,dockRoot,hostControls}=ctx;
 hostControls.pauseTimeline();
 dockRoot.innerHTML=html;
 const style=document.createElement('style');style.textContent=css;dockRoot.append(style);
 const panel=dockRoot.querySelector('section')!;
 panel.hidden=false;
 const request:typeof fetch=async(url,init)=>{
  if(init?.method?.toUpperCase()==='POST')await hostControls.whenPreferencesSaved?.();
  return fetch(typeof url==='string'&&!url.startsWith('/_engine/')?apiBase+url:url,init);
 };
 const pick=async(x:number,y:number)=>countryAt(await map.renderer.countries(),map.renderer.state.regionTimeline,wrapLon(x/EARTH_R)*EARTH_R,y);
 return {panel,request,pick};
}
