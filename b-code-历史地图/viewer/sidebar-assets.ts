import {validateSidebar,type HistorySidebar,type SidebarFlag} from '../contracts/history-sidebar.js';
import {isWestward} from '../contracts/westward.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import fallback from '../../z-视频/[正片]昭昭天命/sidebar.json' with {type:'json'};
import {decodePicture} from './inset.js';

// A still-running older Studio host can supply the project without its sidecar.
export function projectSidebar(t:HistoricalTimeline){
 return t.sidebar??(isWestward(t)&&t.direction?.home==='USA'
  ?fallback as HistorySidebar:undefined);
}
const pictures=new WeakMap<SidebarFlag,HTMLImageElement>();
export function flagImage(flag:SidebarFlag){
 const image=pictures.get(flag);
 if(!image)throw Error('旗帜尚未加载 '+flag.from);
 return image;
}
export async function prepareSidebar(data?:HistorySidebar){
 if(!data)return;
 data=validateSidebar(data);
 for(const f of data.flags){
  if(f.kind!=='image'||pictures.has(f))continue;
  const image=await decodePicture(f.src);
  if(image.width>1800||image.height>1200)throw Error('旗帜图片尺寸过大');
  pictures.set(f,image);
 }
 return data;
}
