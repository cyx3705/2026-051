import type {DirectoryState} from './command-directory.js';
import {createCommandDirectory} from './command-directory.js';
const home=document.querySelector('main')!;
function directoryAvailability(s:DirectoryState){
 const map:{battle:string[];host:string[]}={battle:[],host:[]};
 for(const id of s.availableBattleTools??[])map[id==='export'?'host':'battle'].push(id);
 return {map,panel:{}};
}
 const directory=createCommandDirectory(home,directoryAvailability);
 directory.open();
 const sync=()=>{
  const app=(top as Window & {nomos?:{state:{combatVisible:boolean};combatLayer:{availableTools():string[]}}}).nomos;
  directory.sync({combatVisible:!!app?.state.combatVisible,availableBattleTools:app?.combatLayer.availableTools()});
 };
 sync();const timer=setInterval(sync,1000);
 window.onpagehide=()=>clearInterval(timer);
