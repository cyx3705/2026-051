import type {Camera} from '../../b-code-共享组件/media/src/engine-types.js';
import type {OpeningStage} from '../contracts/history-opening.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import {coverGrid,coverLettering} from '../contracts/history-cover.js';

type Context=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;

// Printed over the live globe. All map colours remain in the host fields.
export function drawHistoryCover(c:Context,t:HistoricalTimeline,
 stage:OpeningStage,camera:Camera,w:number,h:number,left=0,right=w){
 if(!stage.shade||!stage.cover)return;
 const {title,subject,years}=coverLettering(t);
 c.save();
 c.globalAlpha=stage.shade;
 const shade=c.createLinearGradient(w*.34,0,w,0);
 shade.addColorStop(0,'rgba(4,17,27,0)');shade.addColorStop(.27,'rgba(4,17,27,.12)');
 shade.addColorStop(.58,'rgba(5,22,35,.80)');shade.addColorStop(1,'#040f1a');
 c.fillStyle=shade;c.fillRect(0,0,w,h);
 const falloff=c.createLinearGradient(0,0,0,h);
 for(const [n,a] of [[0,.55],[.22,.04],[.5,0],[.72,.02],[1,.82]])
  falloff.addColorStop(n,'rgba(3,15,24,'+a+')');
 c.fillStyle=falloff;c.fillRect(0,0,w,h);
 c.globalAlpha=stage.ornament;
 c.strokeStyle='rgba(246,225,168,.22)';c.lineWidth=.95;c.beginPath();
 for(const p of coverGrid(camera,w,h)){
  c.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
 }
 c.stroke();
 const spanWidth=right-left;
 const wide=spanWidth/h>=1.55;
 const unit=Math.min(spanWidth/(wide?1920:1440),h/1080);
 const cx=wide?1414:1104,span=wide?904:552;
 c.translate(left+spanWidth/2,h/2);c.scale(unit,unit);c.translate(wide?-960:-720,-540);
 const gold='#e7c584',ivory='#fff3d6';
 const serif='Georgia,"Source Han Serif SC","Noto Serif SC",STSong,SimSun,serif';
 c.textAlign='center';c.textBaseline='middle';
 function spaced(text:string,x:number,y:number,size:number,tracking:number,limit:number,color:string,weight=400){
  c.save();c.translate(x,y);c.font=weight+' '+size+'px '+serif;
  const chars=Array.from(text),widths=chars.map(ch=>c.measureText(ch).width);
  const total=widths.reduce((a,b)=>a+b,0)+tracking*(chars.length-1);
  const k=Math.min(1,limit/total);c.scale(k,k);
  c.fillStyle=color;c.shadowColor='#020912';c.shadowBlur=6.5*unit;c.shadowOffsetY=2*unit;
  let left=-total/2;
  chars.forEach((ch,i)=>{c.fillText(ch,left+widths[i]/2,0);left+=widths[i]+tracking;});
  c.restore();
 }
 function rule(x:number,y:number,half:number,gap:number){
  c.fillStyle=gold;
  for(const d of [1,-1]){
   c.fillRect(x+d*gap,y,d*(half-gap),1.5);
   c.save();c.translate(x+d*half,y+.75);c.rotate(Math.PI/4);c.fillRect(-3,-3,6,6);c.restore();
  }
 }
 function compass(y:number){
  rule(cx,y,span*.43,85);
  c.save();c.translate(cx,y);c.strokeStyle=gold;c.lineWidth=1.2;
  for(const radius of [43,48]){c.beginPath();c.arc(0,0,radius,0,2*Math.PI);c.stroke();}
  for(let i=0;i<72;i++){
   const major=i%9===0;
   c.fillStyle=gold;c.fillRect(-.65,49,1.3,major?10:i%3?3:6);
   c.rotate(Math.PI/36);
  }
  for(let i=0;i<8;i++){
   const r=i%2?34:68;
   c.beginPath();c.moveTo(0,-r);c.lineTo(7,0);c.lineTo(-7,0);c.closePath();
   c.fillStyle='#0b2230';c.fill();c.stroke();
   c.beginPath();c.moveTo(0,-r);c.lineTo(7,0);c.lineTo(0,0);c.fillStyle=gold;c.fill();
   c.rotate(Math.PI/4);
  }
  c.beginPath();c.arc(0,0,6,0,Math.PI*2);c.fillStyle=ivory;c.fill();c.restore();
 }
 compass(wide?237:127);
 c.globalAlpha=stage.dates;
 spaced(stage.cover.kicker,cx,wide?356:237,wide?39:30,wide?9:6,span*.89,gold);
 c.globalAlpha=stage.title;
 if(wide)spaced(title,cx,538,220,7,span,ivory,700);
 else{
  const chars=Array.from(title),middle=Math.ceil(chars.length/2);
  spaced(chars.slice(0,middle).join(''),cx,405,236,14,span,ivory,700);
  spaced(chars.slice(middle).join(''),cx,654,236,14,span,ivory,700);
 }
 c.globalAlpha=stage.dates;
 const base=wide?732:840;
 const caption=wide?48:42;
 rule(cx,base,span*.43,caption*3.5);
 spaced(subject,cx,base,caption,12,caption*6.3,gold,600);
 spaced(years,cx,base+91,wide?54:49,4,span*.86,ivory);
 c.restore();
 c.save();c.translate(left,h);c.scale(unit,unit);c.globalAlpha=stage.coverDate?stage.fields:0;
 c.textAlign='left';c.fillStyle=ivory;c.font='italic 32px Georgia';c.fillText('MapLab',64,-63);
 c.fillStyle=gold;c.fillRect(202,-78,1.5,30);
 c.font='25px '+serif;c.fillText(stage.cover.region+'   /   '+stage.cover.date.replaceAll('-','.'),227,-62);
 c.restore();
}
