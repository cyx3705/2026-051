import type {PhotoBox} from './photo-box.js';
import {islandSelector} from './photo-islands.js';

let source:Promise<ReturnType<typeof islandSelector>>|undefined;
self.onmessage=async({data}:{data:{id:number;box?:PhotoBox}})=>{
 try{
  source??=fetch('/_engine/water/coast.bin').then(async response=>{
   if(!response.ok)throw Error();
   return islandSelector(await response.arrayBuffer());
  });
  const select=await source;
  if(data.box)self.postMessage({id:data.id,geometry:select(data.box)});
 }catch{
  source=undefined;
  self.postMessage({id:data.id,error:'无法读取岛屿海岸线，请重试。'});
 }
};
