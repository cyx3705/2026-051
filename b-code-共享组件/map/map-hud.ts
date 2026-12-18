import type {Camera} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {nomosFont} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

const LOGO_BASE_FONT=320;
const LOGO_SPRITE_PAD=28;
function logoCanvas(width:number,height:number){
 if(typeof OffscreenCanvas!=='undefined')return new OffscreenCanvas(width,height);
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas;
}
let logoSpriteCache:{ink:ReturnType<typeof logoCanvas>;textW:number;w:number;h:number}|null=null;
function getNomosLogoSprite(){
 if(logoSpriteCache)return logoSpriteCache;
 const measureCanvas=logoCanvas(16,16);
 const mctx=measureCanvas.getContext('2d') as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
 mctx.font=nomosFont(LOGO_BASE_FONT,400);
 const textW=mctx.measureText('Nomos').width;
 const w=Math.ceil(textW+LOGO_SPRITE_PAD*2);
 const h=Math.ceil(LOGO_BASE_FONT*1.35+LOGO_SPRITE_PAD*2);
 const ink=logoCanvas(w,h);
 const ctx=ink.getContext('2d') as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
 ctx.font=nomosFont(LOGO_BASE_FONT,400);
 ctx.textBaseline='middle';
 ctx.textAlign='left';
 ctx.fillStyle='#1e2421';
 ctx.filter='blur(0.85px)';
 ctx.fillText('Nomos',LOGO_SPRITE_PAD,h/2);
 logoSpriteCache={ink,textW,w,h};
 return logoSpriteCache;
}

const clamp01=(x:number)=>Math.max(0,Math.min(1,x));
// Quintic smootherstep (C2 continuous): zero velocity & acceleration at phase ends for calm, steady motion.
const ease=(x:number)=>{const t=clamp01(x);return t*t*t*(t*(t*6-15)+10);};
const ramp=(t:number,a:number,b:number)=>t<=a?0:t>=b?1:ease((t-a)/(b-a));

function niceScaleMetres(rawMetres:number):{metres:number;label:string}{
 const steps=[5000,10000,20000,25000,50000,100000,200000,250000,500000,1000000,2000000];
 let best=steps[0];
 for(const s of steps)if(s<=rawMetres*1.15)best=s;
 return{metres:best,label:best>=1000?`${Math.round(best/1000)} km`:`${best} m`};
}

function roundRectPath(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
 const rad=Math.min(r,w/2,h/2);
 ctx.beginPath();
 ctx.moveTo(x+rad,y);
 ctx.arcTo(x+w,y,x+w,y+h,rad);
 ctx.arcTo(x+w,y+h,x,y+h,rad);
 ctx.arcTo(x,y+h,x,y,rad);
 ctx.arcTo(x,y,x+w,y,rad);
 ctx.closePath();
}

const cardTop=26,cardHeight=64;
export function hudGroundScale(scale:number,latitude?:number){
 return latitude===undefined?scale:scale*Math.max(.28,Math.cos(latitude));
}

// The settled video card and the viewer use the same transparent pixel strip.
// Rasterize only when its resolution, ground scale, or displayed second changes.
export function createSettledHud(canvas:HTMLCanvasElement,logo?:HTMLImageElement){
 const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
 let lastSecond=-1,lastScale=-1,lastLabel:string|undefined,lastLogoWidth=-1;
 let rect:ReturnType<typeof drawMapHud>;
 return (width:number,camera:Camera,time:number,ground:number,clockLabel?:string)=>{
  const stripHeight=Math.ceil((cardTop+cardHeight+2)*width/1920),second=Math.floor(time);
  const resized=canvas.width!==width||canvas.height!==stripHeight;
  // The first frame can precede the image load. Refresh both the painted
  // card and its DOM bounds when the logo acquires its intrinsic size.
  const logoWidth=logo?.naturalWidth??0;
  if(resized||lastLogoWidth!==logoWidth||lastSecond!==second||lastScale!==ground||lastLabel!==clockLabel){
   lastLogoWidth=logoWidth;
   if(resized){
    canvas.width=width;canvas.height=stripHeight;
   }
   ctx.clearRect(0,0,width,stripHeight);
   rect=drawMapHud(ctx,camera,width,undefined,second,ground,clockLabel,logo);
   lastSecond=second;lastScale=ground;lastLabel=clockLabel;
  }
  return rect;
 };
}

export function createCornerHud(canvas:HTMLCanvasElement,trigger:HTMLElement,dateTrigger:HTMLElement,logo?:HTMLImageElement){
 const paint=createSettledHud(canvas,logo);
 let cssWidth=0,lastRatio=0,lastCardWidth=0,lastYear=-1,lastDay=-1,dateLabel='';
 return (width:number,pixelWidth:number,camera:Camera,latitude:number|undefined,year:number,simTime:number,historicalDate?:string)=>{
  // One completed simulation second advances the calendar by one day.
  const day=Math.floor(simTime+1e-8);
  if(historicalDate){
   dateLabel=historicalDate;
   lastYear=-1;
  }else if(lastYear!==year||lastDay!==day){
   const date=new Date(0);
   date.setUTCFullYear(year,0,day+1);
   dateLabel=date.toISOString().split('T')[0];
   lastYear=year;lastDay=day;
  }
  const accessibleDate=`地图日期 ${dateLabel}`;
  if(canvas.getAttribute('aria-label')!==accessibleDate)canvas.setAttribute('aria-label',accessibleDate);
  const ratio=pixelWidth/width;
  const rect=paint(pixelWidth,camera,0,hudGroundScale(camera.scale/ratio,latitude),dateLabel);
  if(cssWidth===width&&lastRatio===ratio&&lastCardWidth===rect.width)return;
  cssWidth=width;lastRatio=ratio;lastCardWidth=rect.width;
  canvas.style.height=canvas.height/ratio+'px';
  const top=rect.y/ratio+'px',heightPx=rect.height/ratio+'px';
  Object.assign(trigger.style,{left:rect.x/ratio+'px',top,width:(rect.dateX-rect.x)/ratio+'px',height:heightPx});
  Object.assign(dateTrigger.style,{left:rect.dateX/ratio+'px',top,width:(rect.x+rect.width-rect.dateX)/ratio+'px',height:heightPx});
  dateTrigger.hidden=false;
 };
}

type HudContext=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
interface HudPanel {
 x:number;y:number;width:number;
 paint(ctx:HudContext,width:number,height:number):void;
}

export function drawMapHud(
 ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,
 rcam:Camera,
 rw:number,
 animationTime:number|undefined,
 simTime:number,
 groundScaleOverride?:number,
 clockLabel?:string,
 logo?:HTMLImageElement,
 panel?:HudPanel
){
 const hs=rw/1920;
 const introT=animationTime??Infinity;
 const scaleU=ramp(introT,.25,1.35);
 const timeU=ramp(introT,1.35,2.45);
 const sprite=logo?undefined:getNomosLogoSprite();
 const logoScale=36*hs/LOGO_BASE_FONT;
 const imageH=44*hs;
 const imageW=logo?imageH*logo.naturalWidth/Math.max(1,logo.naturalHeight):0;
 const padX=22*hs;
 const logoBoxW=(sprite?sprite.textW*logoScale:imageW)+padX*2;
 const boxH=panel?Math.round(cardHeight*hs):cardHeight*hs;
 const remaining=panel?panel.width-logoBoxW:0;
 const scaleFullW=panel?Math.round(remaining*.45):172*hs;
 const timeFullW=panel?remaining-scaleFullW:(clockLabel?172:138)*hs;
 const scaleSecW=scaleFullW*scaleU,timeSecW=timeFullW*timeU;
 const totalW=logoBoxW+scaleSecW+timeSecW;
 const x=panel?.x??28*hs,y=panel?.y??cardTop*hs;
 const dateX=x+logoBoxW+scaleSecW;

 ctx.save();
 if(panel){
  ctx.save();ctx.translate(x,y);panel.paint(ctx,totalW,boxH);ctx.restore();
 }else drawDefaultPanel(ctx,x,y,totalW,boxH,hs);

 const textMidY=y+boxH/2+1.5*hs;
 ctx.save();
 ctx.imageSmoothingEnabled=true;
 ctx.imageSmoothingQuality='high';
 if(logo){
  ctx.drawImage(logo,x+padX,textMidY-imageH/2,imageW,imageH);
 }else if(sprite){
  ctx.drawImage(sprite.ink,x+padX-LOGO_SPRITE_PAD*logoScale,textMidY-sprite.h*logoScale/2,sprite.w*logoScale,sprite.h*logoScale);
 }
 ctx.restore();

 if(scaleSecW>0){
  ctx.save();
  roundRectPath(ctx,x+logoBoxW,y,scaleSecW,boxH,0);
  ctx.clip();
  const sx=x+logoBoxW;
  ctx.strokeStyle='rgba(32,38,35,0.24)';
  ctx.lineWidth=1.2*hs;
  ctx.beginPath();ctx.moveTo(sx,y+12*hs);ctx.lineTo(sx,y+boxH-12*hs);ctx.stroke();

  ctx.translate(scaleSecW-scaleFullW,0);
  const barMaxPx=124*hs;
  const effScale=groundScaleOverride&&groundScaleOverride>0?groundScaleOverride:rcam.scale;
  const nice=niceScaleMetres(effScale*barMaxPx);
  const barPx=Math.max(36*hs,Math.min(barMaxPx,nice.metres/effScale));
  const barLeft=sx+(panel?(scaleFullW-barPx)/2:22*hs),barBottom=y+boxH-17*hs,barH=6*hs,barTop=barBottom-barH;

  if(barPx>=48*hs){
   ctx.fillStyle='#686458';
   ctx.font=nomosFont(Math.round(10.5*hs),400);
   ctx.textBaseline='bottom';
   ctx.textAlign='left';
   ctx.fillText('0',barLeft,barTop-5*hs);
  }
  ctx.fillStyle='#1e2421';
  ctx.font=nomosFont(Math.round(12.5*hs),500);
  ctx.textBaseline='bottom';
  ctx.textAlign='right';
  ctx.fillText(nice.label,barLeft+barPx,barTop-5*hs);

  ctx.strokeStyle='#1e2421';
  ctx.lineWidth=1.4*hs;
  ctx.strokeRect(barLeft,barTop,barPx,barH);
  ctx.fillStyle='#1e2421';
  const segW=barPx/4;
  ctx.fillRect(barLeft,barTop,segW,barH);
  ctx.fillRect(barLeft+segW*2,barTop,segW,barH);
  ctx.restore();
 }

 if(timeSecW>0){
  ctx.save();
  const tx=dateX;
  roundRectPath(ctx,tx,y,timeSecW,boxH,0);
  ctx.clip();
  ctx.strokeStyle='rgba(32,38,35,0.24)';
  ctx.lineWidth=1.2*hs;
  ctx.beginPath();ctx.moveTo(tx,y+12*hs);ctx.lineTo(tx,y+boxH-12*hs);ctx.stroke();

  const mins=Math.floor(simTime/60),secs=Math.floor(simTime%60);
  const timeStr=clockLabel??`T + ${mins}:${String(secs).padStart(2,'0')}`;
  ctx.translate(timeSecW-timeFullW,0);
  ctx.fillStyle='#1e2421';
  ctx.font=nomosFont(Math.round(25*hs),400);
  ctx.textBaseline='middle';
  ctx.textAlign=panel?'center':'left';
  if(panel)ctx.fillText(timeStr,tx+timeFullW/2,textMidY,timeFullW-36*hs);
  else ctx.fillText(timeStr,tx+18*hs,textMidY);
  ctx.restore();
 }

 ctx.restore();
 return {x,y,width:totalW,height:boxH,dateX};
}

function drawDefaultPanel(ctx:HudContext,x:number,y:number,totalW:number,boxH:number,hs:number){
 roundRectPath(ctx,x,y,totalW,boxH,hs);
 ctx.fillStyle='rgba(244,239,228,0.97)';
 ctx.fill();
 ctx.lineWidth=1.6*hs;
 ctx.strokeStyle='rgba(32,38,35,0.95)';
 ctx.stroke();

 const innerInset=4*hs;
 if(totalW>innerInset*3&&boxH>innerInset*3){
  roundRectPath(ctx,x+innerInset,y+innerInset,totalW-innerInset*2,boxH-innerInset*2,0.5*hs);
  ctx.lineWidth=0.8*hs;
  ctx.strokeStyle='rgba(140,107,50,0.72)';
  ctx.stroke();
 }

 const cIn=7*hs,arm=7*hs;
 if(totalW>cIn*2+arm*2&&boxH>cIn*2+arm*2){
  ctx.strokeStyle='rgba(140,107,50,0.85)';
  ctx.lineWidth=1.1*hs;
  ctx.beginPath();
  ctx.moveTo(x+cIn,y+cIn+arm);ctx.lineTo(x+cIn,y+cIn);ctx.lineTo(x+cIn+arm,y+cIn);
  ctx.moveTo(x+totalW-cIn-arm,y+cIn);ctx.lineTo(x+totalW-cIn,y+cIn);ctx.lineTo(x+totalW-cIn,y+cIn+arm);
  ctx.moveTo(x+cIn,y+boxH-cIn-arm);ctx.lineTo(x+cIn,y+boxH-cIn);ctx.lineTo(x+cIn+arm,y+boxH-cIn);
  ctx.moveTo(x+totalW-cIn-arm,y+boxH-cIn);ctx.lineTo(x+totalW-cIn,y+boxH-cIn);ctx.lineTo(x+totalW-cIn,y+boxH-cIn-arm);
  ctx.stroke();
 }
}
