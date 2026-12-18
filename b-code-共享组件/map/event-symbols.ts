import {markerTitles,type EventKind,type MarkerKind,type MedallionKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import {drawSeal,drawEmblem} from './event-emblems.js';
import {medallionStyles,medallions} from './event-medallions.js';
import {sealOffset,sealRadius} from './event-pins.js';
import type {Point} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

type Ctx=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
type SymbolFrame={progress?:number;elapsed?:number;opacity?:number;radius?:number;accent?:string;inkOnly?:boolean};

// The same drawing code serves static labels, a moving pin, a badge in
// a caption, and independent symbols. The host chooses the bounding disc.
export function drawEventSymbol(ctx:Ctx,kind:EventKind,frame:SymbolFrame={}){
 const {progress=1,elapsed=2.5,opacity=1,radius=sealRadius,inkOnly=false}=frame;
 if(opacity<=0||radius<=0)return;
 ctx.save();
 if(Object.hasOwn(markerTitles,kind)){
  const k=kind as MarkerKind;
  if(inkOnly){
   const s=radius/18;
   ctx.scale(s,s);ctx.globalAlpha*=opacity;drawEmblem(ctx,k,progress,true);
  }else{
   ctx.scale(radius/sealRadius,radius/sealRadius);
   drawSeal(ctx,k,progress,opacity);
  }
 }else if(Object.hasOwn(medallions,kind)){
  const k=kind as MedallionKind;
  ctx.globalAlpha*=opacity;
  medallions[k](ctx,0,0,radius,{elapsed},frame.accent??medallionStyles[k].accent);
 }
 ctx.restore();
}

export interface LetterPin {
 kind?:EventKind;angle:number;opacity:number;progress:number;seal:number;
}
export function drawLetterPin(ctx:Ctx,[x,y]:Point,pin:LetterPin,drawLetter:()=>void){
 const {angle:a,kind,opacity,progress,seal}=pin;
 const p={x,y};
  ctx.save();ctx.globalAlpha*=opacity;
  ctx.translate(p.x,p.y);ctx.rotate(a);ctx.lineJoin='round';
  if(kind&&seal){
   ctx.save();ctx.translate(0,-sealOffset);ctx.rotate(-a);
   drawEventSymbol(ctx,kind,{progress,opacity:seal,elapsed:progress*2.2});
   ctx.restore();
  }
  ctx.scale(.92,.92);
  ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-21,-22);ctx.lineTo(-21,-59);
  ctx.lineTo(21,-59);ctx.lineTo(21,-22);ctx.closePath();
  ctx.shadowColor='#12161466';ctx.shadowBlur=5;ctx.shadowOffsetY=2;
  ctx.fillStyle='rgba(30,36,33,.80)';
  ctx.fill();ctx.shadowColor='transparent';
  ctx.strokeStyle='#f9f3e1';ctx.lineWidth=2;ctx.stroke();
  ctx.strokeStyle='#cfb782';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(-16,-47);ctx.lineTo(-16,-54);ctx.lineTo(-9,-54);
  ctx.moveTo(16,-47);ctx.lineTo(16,-54);ctx.lineTo(9,-54);ctx.stroke();
  ctx.translate(0,-39);ctx.rotate(-a);ctx.fillStyle='#fffaf0';drawLetter();
  ctx.restore();
}
