import {randomUUID} from 'node:crypto';
import {filmHold,germany,photoFilm,type PhotoFilmScene,type parsePhotoVideo} from '../contracts/photo-video.js';
import {NOMOS_RENDER_URL} from '../src/paths.js';
import {resolvePhotoSubject} from './country-photo.js';
import {encodeVideo} from './encode-video.js';

type Player=Window & {nomosRender:{load(scene:PhotoFilmScene):Promise<void>}};
export async function exportPhotoVideo(input:ReturnType<typeof parsePhotoVideo>,signal:AbortSignal,progress:(fraction:number)=>void){
 const {rings}=await resolvePhotoSubject({origin:NOMOS_RENDER_URL,country:input.country,signal});
 const scene:PhotoFilmScene={profile:germany,rings,displayQuality:input.displayQuality};
 const filename='country-DEU-'+randomUUID()+'.mp4';
 await encodeVideo({...photoFilm,filename,frameFormat:'jpeg',hold:filmHold,path:'/?render=1&mode=country-photo&video=1',
  prepare:page=>page.evaluate(data=>(window as unknown as Player).nomosRender.load(data),scene),
 },signal,progress);
 return filename;
}
