import {randomUUID} from 'node:crypto';
import {filmTimeline,photoFilm,type PhotoFilmScene,type FilmCity} from '../contracts/photo-video.js';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {rounds} from '../contracts/film-script.js';
import {encodeVideo,withVideoPage} from './encode-video.js';

type Player=Window & {nomosRender:{load(scene:PhotoFilmScene):Promise<FilmCity[]>;reference(stage:string):string}};
const view={...photoFilm,path:'/?render=1&mode=country-photo&video=1'};
export function renderReferences(scene:PhotoFilmScene,dir:string,signal:AbortSignal){
 return withVideoPage(view,signal,async page=>{
  const cityLabels=await page.evaluate(data=>(window as unknown as Player).nomosRender.load(data),scene);
  for(const key of rounds){
   const jpeg=await page.evaluate(layer=>(window as unknown as Player).nomosRender.reference(layer),key);
   await writeFile(join(dir,key+'.jpg'),Buffer.from(jpeg,'base64'));
  }
  return cityLabels;
 });
}
export async function exportFilm(scene:PhotoFilmScene,code:string,signal:AbortSignal,progress:(fraction:number)=>void,music:{file:string;start:number}){
 const timeline=filmTimeline(scene.profile!.markers);
 const filename='country-'+code+'-'+randomUUID()+'.mp4';
 await encodeVideo({...view,duration:timeline.duration,filename,music,frameFormat:'jpeg',
  prepare:async page=>{await page.evaluate(data=>(window as unknown as Player).nomosRender.load(data),scene);},
 },signal,progress);
 return filename;
}
