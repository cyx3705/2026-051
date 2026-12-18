import {titleSide,type OpeningStage} from '../contracts/history-opening.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import type {Camera} from '../../b-code-共享组件/media/src/engine-types.js';
import {defaultBlend,type FieldBlend} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';
import {font} from './map-panel.js';
import {drawWestwardCover} from './westward-cover.js';
import {creditsLayout,type HistoryCredits,type CreditsStage} from '../contracts/history-credits.js';

type Context=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;

// Multiply the host's display gains. In particular never turn a disabled
// field back on, and keep terrain, water and the user's palette intact.
export function openingBlend(base:Partial<FieldBlend>,stage:OpeningStage){
 const blend={...defaultBlend,...base};
 for(const key of ['regionFill','borders','population','economy','ethnicity','traffic','divides'] as const)
  blend[key]=(base?.[key]??1)*(stage.coverDate&&key!=='regionFill'&&key!=='borders'?0:stage.fields);
 blend.cities=(base?.cities??1)*stage.cities;
 blend.events=(base?.events??1)*stage.panel;
 return blend;
}

function tracked(ctx:Context,text:string,y:number,tracking:number,maxWidth:number){
 const letters=Array.from(text);
 const widths=letters.map(letter=>ctx.measureText(letter).width);
 const total=widths.reduce((a,b)=>a+b,0)+tracking*(letters.length-1);
 const scale=Math.min(1,maxWidth/total);
 ctx.save();ctx.translate(0,y);ctx.scale(scale,scale);
 let x=-total/2;
 ctx.textAlign='left';
 for(const [i,letter] of letters.entries()){
  ctx.fillText(letter,x,0);x+=widths[i]+tracking;
 }
 ctx.restore();
}

// A small compass between hairlines recalls the ruled borders of the
// event panel without adding a paper card over the ocean.
function rule(ctx:Context,y:number,span:number,rose:boolean){
 ctx.save();ctx.translate(0,y);
 ctx.strokeStyle=ctx.fillStyle='#e8cd8e';
 ctx.lineWidth=1.25;
 for(const dir of [-1,1]){
  ctx.beginPath();ctx.moveTo(dir*(rose?20:10),0);ctx.lineTo(dir*span,0);ctx.stroke();
  ctx.fillRect(dir*span-1.5,-1.5,3,3);
 }
 if(rose){
  ctx.beginPath();ctx.arc(0,0,9.5,0,Math.PI*2);ctx.stroke();
  for(let i=0;i<4;i++){
   ctx.beginPath();ctx.moveTo(0,-17);ctx.lineTo(3,0);ctx.lineTo(0,0);ctx.closePath();ctx.fill();
   ctx.rotate(Math.PI/2);
  }
 }
 ctx.rotate(Math.PI/4);ctx.fillRect(-3,-3,6,6);ctx.restore();
}

export function drawCredits(ctx:Context,groups:HistoryCredits,stage:CreditsStage,w:number,h:number,left=0,right=w){
 ctx.save();
 ctx.globalAlpha=stage.black;
 ctx.fillStyle='#000';
 ctx.fillRect(0,0,w,h);
 if(stage.black===1){
  const scale=h/1080;
  const width=(right-left)*.9/scale;
  ctx.translate((left+right)/2,0);
  ctx.scale(scale,scale);
  ctx.textAlign='center';ctx.textBaseline='middle';
  function line(text:string,y:number,face:string,color:string,tracking=0){
   if(y< -48||y>1128)return;
   ctx.fillStyle=color;ctx.font=face;
   if(tracking)tracked(ctx,text,y,tracking,width);
   else ctx.fillText(text,0,y,width);
  }
  const {first,heading,entry,gap}=creditsLayout;
  line('参考资料',stage.y,font(64,700),'#f6ead2',16);
  if(stage.y> -100)rule(ctx,stage.y+75,Math.min(255,width/2),true);
  let y=stage.y+first;
  for(const group of groups){
   line(group.heading,y,font(36,600),'#e4c285',7);
   y+=heading;
   for(const [name,source] of group.entries){
    line(name,y,font(34,500),'#f5eedf');
    line(source,y+42,'24px Georgia, serif','#c0b7a5');
    y+=entry;
   }
   y+=gap;
  }
  // Soften the edges without changing the speed of the type.
  const edges=ctx.createLinearGradient(0,0,0,1080);
  edges.addColorStop(0,'#000');edges.addColorStop(.095,'#0000');
  edges.addColorStop(.905,'#0000');edges.addColorStop(1,'#000');
  ctx.fillStyle=edges;ctx.fillRect(-(left+right)/2/scale,0,w/scale,1080);
 }
 ctx.restore();
}

export function drawOpening(ctx:Context,t:HistoricalTimeline,first:Camera,stage:OpeningStage,
 logo:HTMLImageElement,w:number,h:number,camera:Camera,left=0,right=w){
 if(stage.cover){
  drawWestwardCover(ctx,t,stage,camera,w,h,left,right);
  return;
 }
 const side=titleSide(t,first)==='right'?1:-1;
 const span=right-left,s=Math.min(span/1920,h/1080);
 const x=left+span*(.5+side*.265),y=.49*h;
 ctx.save();
 if(stage.shade){
  const shade=ctx.createLinearGradient(left+span*(.5-side*.22),0,left+span*(.5+side*.5),0);
  shade.addColorStop(0,'rgba(8,22,26,0)');
  shade.addColorStop(.35,'rgba(8,22,26,.18)');
  shade.addColorStop(.69,'rgba(8,22,26,.61)');
  shade.addColorStop(1,'rgba(5,17,23,.78)');
  ctx.globalAlpha=stage.shade;ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
 }
 if(stage.ornament){
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.shadowColor='rgba(0,9,12,.52)';ctx.shadowBlur=8*s;ctx.shadowOffsetY=2*s;
  ctx.globalAlpha=stage.ornament;
  rule(ctx,-123,22+252*stage.ornament,true);
  rule(ctx,118,12+211*stage.ornament,false);
  ctx.fillStyle='#f2dca8';ctx.font=font(26,600);
  tracked(ctx,t.opening.subtitle??'历史地图',-175,13,540);
  ctx.globalAlpha=stage.title;ctx.fillStyle='#fff6de';ctx.font='700 96px "Source Han Serif SC","Noto Serif SC",STSong,SimSun,serif';
  tracked(ctx,t.sidebar?.title??t.title,-31+10*(1-stage.title),16,666);
  ctx.globalAlpha=stage.dates;ctx.fillStyle='#f4dfb4';ctx.font='44px Georgia, serif';
  tracked(ctx,t.startDate.slice(0,4)+' — '+t.endDate.slice(0,4),62,3,540);
  ctx.restore();
 }
 if(logo?.naturalWidth&&stage.u>2&&stage.hud<1){
  const d=stage.dock,unit=w/1920;
  const height=(1-d)*52*s+d*44*unit;
  const width=height*logo.naturalWidth/logo.naturalHeight;
  const cx=(1-d)*(x-60*s)+d*(50*unit+width/2);
  const cy=(1-d)*(y+182*s)+d*59.5*unit-90*s*Math.sin(d*Math.PI);
  ctx.globalAlpha=(stage.u<3?stage.dates:1)*(1-stage.hud);
  ctx.shadowColor='rgba(255,245,212,.6)';ctx.shadowBlur=4*s;
  ctx.drawImage(logo,cx-width/2,cy-height/2,width,height);
  ctx.globalAlpha=stage.dates;ctx.shadowColor='rgba(0,9,12,.48)';
  ctx.font='italic '+28*s+'px Georgia, serif';ctx.textAlign='left';ctx.textBaseline='middle';
  ctx.fillStyle='#fff6de';ctx.fillText('MapLab',x-18*s,y+184*s);
 }
 if(stage.light<1){
  ctx.globalAlpha=1-stage.light;ctx.fillStyle='#071115';ctx.fillRect(0,0,w,h);
 }
 ctx.restore();
}
