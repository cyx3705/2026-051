import type {Camera} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {DEG,lonLatToMercator,type GlobeCamera,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {MapEventBoxLayer,normalizeEventBoxStyle,type ProjectedEventBox} from './event-surface.js';
import type {MapEventItem} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-map.js';
import {visibleOccurrences} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import {groupEventLabels} from './event-groups.js';
import {projectEventPoint,withHorizonFade} from './event-projection.js';

// Standalone canvas consumers. In a map frame, use EventFrame.surface so the
// map can lay out annotations against the visible city boxes on the same GPU.
export function createHistoricalEventLayer(){
 const labels=new MapEventBoxLayer();
 return {
  draw(ctx:CanvasRenderingContext2D,events:readonly MapEventItem[],camera:Camera,globe:GlobeCamera,
   frame:GlobeFrame|null,width:number,height:number,style:unknown){
   if(!events.length)return;
   const boxes:(ProjectedEventBox&{groupTitle?:string;date:string;title:string})[]=[];
   const designScale=Math.max(0.75,Math.min(1.35,width/1600));
   for(const event of visibleOccurrences(events)){
    const [lon,lat]=event.coordinates;
    const {x:wx,y:wy}=lonLatToMercator(lon*DEG,lat*DEG);
    const {x,y,visible,limb}=withHorizonFade(projectEventPoint(wx,wy,camera,width,height,globe,frame));
    if(!visible||limb<=0.015||x<0||x>width||y<0||y>height)continue;
    boxes.push({id:event.id,kind:event.kind,text:event.title,title:event.title,date:event.date,groupTitle:event.groupTitle,wx,wy,x,y,alpha:limb,designScale});
   }
   labels.draw(ctx,groupEventLabels(boxes,b=>[b.x,b.y]).map(b=>({...b,text:b.title})),camera,frame,width,height,normalizeEventBoxStyle(style));
  },
  dispose(){labels.dispose();},
 };
}
