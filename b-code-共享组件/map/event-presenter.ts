import type {EventCue,EventFrame,EventSource} from './event-frame.js';
import type {EventMoment} from './event-time.js';
import type {Point} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {EventKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import {drawEventCaption,keepEventCaptionInView,solveEventWorldPose,
 type CaptionViewport,type WorldCaption,type WorldLayoutOptions} from './event-layout.js';
import {projectEventAnchor} from './event-projection.js';
import {drawEventRoutes} from './event-medallions.js';
import {drawEventSymbol} from './event-symbols.js';

type Animated<T extends WorldCaption>=EventCue & {
 kind:EventKind;
 moment:EventMoment;
 accent:string;
 gain?:number;
 routes?:readonly (readonly Point[])[];
} & ({style:'caption';side:-1|0|1;caption:T;layout:WorldLayoutOptions<T>}|
     {style:'symbol';radius:number});

// Dynamic marks are composed after the cached surface. Passing a null canvas
// warms the world pose cache for the same cue without allocating a stamp.
export function presentEvent<T extends WorldCaption>(
 ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|null,
 pass:EventFrame,source:EventSource,viewport:CaptionViewport,request:Animated<T>){
 const cue=pass.submit(source,request);
 if(!cue)return;
 const {camera,view,width:w,height:h}=viewport;
 const {moment,accent,kind}=cue;
 const project=([x,y]:Point)=>projectEventAnchor(x,y,camera,view,w,h);
 const origin=project(cue.anchor);
 const opacity=moment.alpha*cue.opacity*(cue.gain??1);
 if(ctx&&cue.routes?.length&&opacity>0){
  // Split at the globe horizon. Skipping hidden vertices would connect
  // separate visible spans with an artificial line across the map.
  const arcs:Parameters<typeof drawEventRoutes>[4]=[];
  for(const route of cue.routes){
   let span:typeof arcs[number]|undefined;
   for(const p of route){
    const q=project(p);
    if(!q.visible){span=undefined;continue;}
    if(!span){span={pts:[]};arcs.push(span);}
    span.pts.push({x:q.x,y:q.y,alpha:q.limb});
   }
  }
  ctx.save();ctx.globalAlpha*=opacity;
  drawEventRoutes(ctx,22*Math.max(.72,Math.min(1.35,w/1920)),moment.elapsed,accent,arcs);
  ctx.restore();
 }
 const alpha=opacity*origin.limb;
 if(!origin.visible||alpha<=.008)return;
 const draw=(x:number,y:number,radius:number)=>{
  if(!ctx)return;
  ctx.save();ctx.translate(x,y);
  drawEventSymbol(ctx,kind,{elapsed:moment.elapsed,progress:moment.animT,radius,accent,
    opacity:cue.style==='symbol'?alpha:1});
  ctx.restore();
 };
 if(cue.style==='symbol')return draw(origin.x,origin.y,cue.radius);
 const pose=solveEventWorldPose(cue.caption,cue.layout);
 if(!pose)return;
 // Warm viewport-clamped pose cache even when ctx is null so parallel export lanes agree.
 const fit=keepEventCaptionInView(cue.caption,pose,cue.layout,viewport);
 if(!ctx)return;
 drawEventCaption(ctx,fit,origin,camera,view,w,h,alpha,cue.side,accent,draw);
}
