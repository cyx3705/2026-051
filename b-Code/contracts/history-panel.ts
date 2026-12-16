import {eventLetters} from './journey.js';

export const panelWidth=588,header=78,keyHeight=58,contextHeight=196;
const baseHeight=header+contextHeight+keyHeight+eventLetters.length*228+12;

// The settled map HUD uses width-based offsets even for non-16:9 frames.
export function panelMargins(width:number){
 return {side:28*width/1920,vertical:26*width/1920};
}

export function eventPanelLayout(width:number,height:number,panelTop?:number){
 const scale=Math.min(width/1920,height/1080);
 const {side,vertical:top}=panelMargins(width);
 const room=(panelTop??height)-2*top;
 const k=Math.max(.36,Math.min(1,room/scale/baseHeight));
 const margin=panelTop===undefined?side:76;
 return {scale,k,top,height:Math.max(room,scale*k*baseHeight),left:width-margin-panelWidth*k*scale};
}

export const aspect=1.5;
export type InsetBounds={
 hud?:{x:number;width:number};
 dock?:Pick<DOMRect,'top'|'right'|'bottom'>;
 right?:number;
};
export const cardWidth=432,pad=24,imageWidth=cardWidth-2*pad,imageHeight=imageWidth/aspect;

export function insetLayout(width:number,height:number,withTitle:boolean,withCaption:boolean,bounds:InsetBounds={}){
 const {side,vertical}=panelMargins(width);
 let top=withTitle?72:pad,foot=withCaption?60:pad;
 const {hud,dock,right=width}=bounds;
 let x=hud?.x??side,bottom=height-vertical;
 let scale=(hud?.width??cardWidth*width/1920)/cardWidth;
 // In the editor, stack above the left dock when possible. Short
 // viewports leave room beside it, aligned with its lower edge.
 if(dock&&dock.right>x&&dock.top<bottom){
  const gap=12,room=dock.top-2*gap-vertical-64*width/1920;
  if((top+imageHeight+foot)*scale>room){
   const header=withTitle?64:pad,footer=withCaption?48:pad;
   if((header+imageHeight+footer)*scale<=room){top=header;foot=footer;}
   else{x=dock.right+gap;bottom=dock.bottom;}
  }
  if(x<dock.right)bottom=dock.top-gap;
 }
 const cardHeight=top+imageHeight+foot;
 scale=Math.min(scale,(right-x-side)/cardWidth,(bottom-vertical)/cardHeight);
 return {x,y:bottom-cardHeight*scale,scale,top,foot,cardHeight};
}
