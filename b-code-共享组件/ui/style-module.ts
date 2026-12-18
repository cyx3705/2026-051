import type {PanelCommand,ViewerSnapshot,ViewerSettings} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {node,section} from './panel-elements.js';
import {stylePicker} from '../viewer/map-styles.js';
import {controls} from '../contracts/viewer-controls.js';
import {controlWidget} from './control-widget.js';
export function mount(style:HTMLElement,_tell:unknown,perform:(command:PanelCommand)=>void){
 const fieldWidgets:{key:keyof ViewerSettings;widget:ReturnType<typeof controlWidget>}[]=[];
function field(parent:HTMLElement,key:keyof ViewerSettings){
 const widget=controlWidget(controls.find(c=>c.key===key)!,value=>perform({kind:'setting',key,value} as PanelCommand));
 fieldWidgets.push({key,widget});parent.append(widget.element);
}
function fields(parent:HTMLElement,keys:(keyof ViewerSettings)[]){const n=node('div',undefined,'fields');keys.forEach(k=>field(n,k));parent.append(n);}
const samples=node('div',undefined,'style-grid');
const syncStyle=stylePicker(samples,value=>perform({kind:'setting',key:'mapStyle',value}));
style.append(samples);
field(section(style,'行政标注'),'polityLanguage');
const tuning=section(style,'画面调整');
const resetTone=node('button','恢复默认');
resetTone.onclick=()=>{
 for(const [key,value] of [['paperLightness',.5],['saturation',1],['contrast',1]] as const)
  perform({kind:'setting',key,value});
};
tuning.querySelector('h2')!.append(resetTone);
fields(tuning,['paperLightness','saturation','contrast']);
tuning.append(node('p','饱和度和对比度按所选风格调整，100% 为该风格的默认值。'));
 return {paint(s:ViewerSnapshot){
  for(const {key,widget} of fieldWidgets)widget.sync(s.settings[key],key==='paperLightness'&&(!s.gpu||s.settings.mapStyle==='natural'));
  syncStyle(s.settings);
 }};
}
