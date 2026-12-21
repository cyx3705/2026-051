import {validateSidebar,type HistorySidebar,type SidebarFlag} from '../contracts/history-sidebar.js';
import {decodePicture} from './inset.js';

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
