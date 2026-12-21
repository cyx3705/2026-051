import {mkdir,writeFile,realpath,readFile,lstat} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {readRenderAppearance} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {withVideoPage} from '../../b-code-共享组件/media/host/encode-video.js';
import {NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';
import {lonLatToMercator,DEG} from '../../b-code-共享组件/media/src/globe-math.js';
import type {FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';
import {validPhotoId} from '../contracts/project.js';
import {openHistoryProject,registeredSource} from './history-projects.js';

// MODE-HISTORY-071. One-shot inputs never enter the timeline or its image files.
export type PhotoRequest={eventId:string;lon?:number;lat?:number;heightKm:number;pitch?:number;bearing?:number};
export type PhotoFrame=FrameConfig&{bearing:number;photoDate:string};
export type PhotoAPI={renderAt(t:number,frame:PhotoFrame):Promise<HTMLCanvasElement>};

export function photoFrame(date:string,center:number[],input:PhotoRequest):PhotoFrame{
 const {lon=center[0],lat=center[1],pitch=0,bearing=0,heightKm}=input;
 if(![lon,lat,heightKm,pitch,bearing].every(Number.isFinite)||Math.abs(lon)>180||Math.abs(lat)>85||
    heightKm<=0||heightKm>20000||pitch<0||pitch>85||Math.abs(bearing)>360)
  throw Error('拍照经纬度、纵向公里数、俯仰或方位无效');
 const height=960;
 return {width:1440,height,projection:'globe',photoDate:date,
  camera:{...lonLatToMercator(lon*DEG,lat*DEG),scale:heightKm*1000/(height*Math.cos(lat*DEG))},
  globePitch:pitch,bearing:bearing*DEG,globeLighting:'studio',
  layers:{height:true,landscape:true,water:true,regionFill:true,borders:true,cities:true,events:false}};
}

export async function photoDirectory(projectPath:string,create=false){
 const parent=await realpath(dirname(projectPath));
 const dir=join(parent,'insets');
 if(create)await mkdir(dir,{recursive:true});
 if(await realpath(dir)!==dir)throw Error('局部图目录不可重定向');
 return dir;
}

export async function readHistoryPhoto(id:string,event:string){
 const source=await registeredSource(id);
 if(!source||!validPhotoId(event)||!source.project.payload.direction?.markers?.[event]?.inset)
  throw Error('未登记的历史局部图');
 const path=join(await photoDirectory(source.path),event+'.webp');
 const stat=await lstat(path);
 if(!stat.isFile()||stat.size>10*1024*1024)throw Error('无效的局部图片');
 return readFile(path);
}

export async function takeHistoryPhotos(id:string,photos:PhotoRequest[],signal:AbortSignal){
 if(!Array.isArray(photos)||!photos.length||photos.length>32)throw Error('每次可拍摄 1 至 32 张地图');
 const {project,projectPath}=await openHistoryProject(id);
 const used=new Set<string>();
 const shots=photos.map(input=>{
  const event=input?.eventId;
  const shot=project.payload.shots?.find(s=>s.entry&&s.ids[0]===event);
  if(!validPhotoId(event)||!shot?.entry||used.has(event))throw Error('无效、重复或未入镜的事件 '+event);
  used.add(event);
  return {event,frame:photoFrame(shot.date,shot.entry.coordinates,input)};
 });
 const dir=await photoDirectory(projectPath,true);
 const appearance=await readRenderAppearance(NOMOS_RENDER_URL,signal);
 return withVideoPage({width:1440,height:960,path:'/?render=1&mode=historical-map&still=1',appearance},signal,async page=>{
  const files:string[]=[];
  for(const {event,frame} of shots){
   signal.throwIfAborted();
   const data=await page.evaluate(async frame=>{
    const api=(window as unknown as {nomosRender:PhotoAPI}).nomosRender;
    const canvas=await api.renderAt(0,frame);
    if(canvas.width!==frame.width||canvas.height!==frame.height)throw Error('地图照片尺寸不匹配');
    return canvas.toDataURL('image/webp',.96);
   },frame);
   if(!data.startsWith('data:image/webp;base64,'))throw Error('浏览器不支持 WebP 编码');
   const path=join(dir,event+'.webp');
   await writeFile(path,Buffer.from(data.split(',')[1],'base64'),{flag:'wx'});
   files.push(path);
  }
  return {files};
 });
}
