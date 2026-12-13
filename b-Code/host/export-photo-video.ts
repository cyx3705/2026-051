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
export async function exportFilm(scene:PhotoFilmScene,outputDir:string,filename:string,signal:AbortSignal,progress:(fraction:number)=>void,music:{file:string;start:number}){
 const timeline=filmTimeline(scene.profile!.markers);
 const flowMetadata=scene.profile?.maxFlow
  ?'HydroRIVERS v1.0 model-flow data. Lehner, B. & Grill, G. (2013), Global river hydrography and network routing: baseline data and new approaches to study the world’s large river systems, Hydrological Processes 27(15):2171–2186, https://doi.org/10.1002/hyp.9740. This product incorporates HydroSHEDS version 1 data © World Wildlife Fund, Inc. (2006–2022), used under license. WWF has not evaluated the data as altered and incorporated in this product and gives no warranty regarding its accuracy, completeness, currency, or suitability. Portions incorporate rights of © USGS (2006–2008), NASA (2000–2005), ESRI (1992–1998), CIAT (2004–2006), UNEP-WCMC (1993), WWF (2004), Commonwealth of Australia (2007), and Her Royal Majesty and the British Crown, used under license. HydroSHEDS v1: https://www.hydrosheds.org. Citation: Lehner, B., Verdin, K. & Jarvis, A. (2008), Eos 89(10):93–94.'
  :undefined;
 const populationMetadata=scene.profile?.divisionStats
  ?'Population estimates adapted from GHS-POP R2023A, Schiavina, Freire, Carioli & MacManus (2023), European Commission JRC, https://doi.org/10.2905/2FF68A52-5B5B-4A22-8F40-C41DA8332CFE. Administrative units adapted from Natural Earth Admin 1 (5.1.1).'
  :undefined;
 const urbanMetadata=scene.profile?.cityStats
  ?'Continuous urban areas estimated using GHS-SMOD and GHS-POP R2023A (2025), European Commission JRC, https://human-settlement.emergency.copernicus.eu/ghs_smod2023.php. Place names adapted from Natural Earth and © OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/copyright.'
  :undefined;
 const ethnicMetadata=scene.profile?.ethnicity
  ?[scene.profile.ethnicity.source,scene.profile.ethnicity.censusScope?scene.profile.ethnicity.reason:undefined,scene.profile.ethnicity.groups.some(g=>g.regionIds?.length)?
   'Settlement outlines simplified and clipped from GeoEPR 2023, Vogt et al. https://icr.ethz.ch/data/epr/geoepr/beta.html CC BY-NC-SA 4.0 https://creativecommons.org/licenses/by-nc-sa/4.0/':undefined].filter(Boolean).join('\n')
  :undefined;
 const comment=[populationMetadata,urbanMetadata,flowMetadata,ethnicMetadata].filter(Boolean).join('\n');
 await encodeVideo({...view,duration:timeline.duration,outputDir,filename,music,frameFormat:'jpeg',independentFrames:true,
  ...(comment?{metadata:{comment}}:{}),
  prepare:async page=>{await page.evaluate(data=>(window as unknown as Player).nomosRender.load(data),scene);},
 },signal,progress);
}
