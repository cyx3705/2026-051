import type {Camera} from '../src/engine-types.js';
import {DEG,lonLatToMercator,type GlobeCamera,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {MapEventBoxLayer,normalizeEventBoxStyle,type ProjectedEventBox} from '../src/viewer-runtime.js';
import type {HistoricalEvent} from '../contracts/project.js';

import {groupEventLabels} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-groups.js';

export function createHistoricalEventLayer(){
 const labels=new MapEventBoxLayer();
 return {
  draw(ctx:CanvasRenderingContext2D,events:readonly HistoricalEvent[],camera:Camera,globe:GlobeCamera,
   frame:GlobeFrame|null,width:number,height:number,style:unknown){
   if(!events.length)return;
   const boxes:(ProjectedEventBox&{groupTitle?:string;date:string;title:string})[]=[];
   const designScale=Math.max(0.75,Math.min(1.35,width/1600));
   for(const event of events){
    const [lon,lat]=event.coordinates;
    const {x:wx,y:wy}=lonLatToMercator(lon*DEG,lat*DEG);
    const point=frame?globe.projectMercator(wx,wy,frame):{
     x:(wx-camera.x)/camera.scale+width/2,y:(camera.y-wy)/camera.scale+height/2,visible:true,limb:1,
    };
    const {x,y,visible,limb}=point;
    if(!visible||limb<=0.015||x<0||x>width||y<0||y>height)continue;
    boxes.push({id:event.id,text:event.title,title:event.title,date:event.date,groupTitle:event.groupTitle,wx,wy,x,y,alpha:Math.min(1,limb/0.16),designScale});
   }
   labels.draw(ctx,groupEventLabels(boxes,b=>[b.x,b.y]).map(b=>({...b,text:b.title})),camera,frame,width,height,normalizeEventBoxStyle(style));
  },
  dispose(){labels.dispose();},
 };
}
