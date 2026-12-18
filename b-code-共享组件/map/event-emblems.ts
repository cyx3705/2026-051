import type {MarkerKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
import {sealRadius} from './event-pins.js';
type Ctx=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
const turn=2*Math.PI;
const ease=(v:number)=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};

// Same engraved motif in the moving map seal and the fixed margin of a reading.
// All strokes are in design pixels about the origin. t=1 is the printed state.
export function drawEmblem(c:Ctx,kind:MarkerKind,t:number,dark=false){
 const paper=dark?'#564823':'#fff5d8',gold=dark?'#926b2c':'#efc674';
 const stage=(from:number,to:number)=>ease((t-from)/(to-from));
 const a=stage(0,.58),b=stage(.28,.91),end=stage(.58,1);
 c.save();c.lineCap='round';c.lineJoin='round';c.lineWidth=2.2;
 function path(points:number[],color=paper,fill=false){
  c.beginPath();c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
  if(fill){c.closePath();c.fillStyle=color;c.fill();}
  else{c.strokeStyle=color;c.stroke();}
 }
 function circle(x:number,y:number,r:number,color=gold,fill=false){
  c.beginPath();c.arc(x,y,r,0,turn);
  if(fill){c.fillStyle=color;c.fill();}else{c.strokeStyle=color;c.stroke();}
 }
 function layer(alpha:number,paint:()=>void){
  if(alpha<=0)return;
  c.save();c.globalAlpha*=alpha;paint();c.restore();
 }
 function star(){
  const points:number[]=[];
  for(let i=0;i<10;i++){
   const r=i%2?7.7:17,x=i*turn/10;
   points.push(Math.sin(x)*r,-Math.cos(x)*r);
  }
  return points;
 }
 switch(kind){
  case 'conflict':{
   // Opposing strokes meet, then the impact opens out into a burst.
   const p=stage(.18,.67),r=10+8*p-3*end;
   for(let i=0;i<8;i++){
    c.rotate(turn/8);
    const h=i%2?r*.7:r;
    path([0,-h-3,-2.8,-4,0,0,2.8,-4],i%2?paper:gold,true);
   }
   layer(1-b,()=>{for(const k of [-1,1])path([k*(19-11*a),0,k*(15-11*a),0],paper);});
   circle(0,0,2+2*b,paper,true);break;
  }
  case 'seat':{
   path([-16*a,14,16*a,14],gold);
   for(let j=0;j<4;j++){
    const x=-10.5+7*j,g=stage(.08+j*.07,.63+j*.07);
    layer(g,()=>path([x,9,x,9-12*g]));
   }
   layer(b,()=>{
    c.translate(0,6*(1-b));
    path([-16,-6,0,-16,16,-6,-16,-6],gold);
    circle(0,-10,1.6,paper,true);
   });
   break;
  }
  case 'claim':{
   path([-11,15,-11,15-29*a]);circle(-11,15-30*a,2,gold,true);
   layer(b,()=>{
    c.translate(-8,0);c.scale(b,1);
    c.beginPath();c.moveTo(0,-11);c.bezierCurveTo(9,-17,15,-4,24,-10);
    c.lineTo(24,3);c.bezierCurveTo(14,10,9,-4,0,3);c.closePath();c.fillStyle=gold;c.fill();
   });
   break;
  }
  case 'diplomacy':{
   // A quill leaves a short signed line.
   const x=-15+18*stage(.04,.72);
   c.strokeStyle=gold;c.beginPath();c.moveTo(-16,13);
   for(let i=-16;i<=x;i++)c.lineTo(i,13+Math.sin(i*.57)*1.5);
   c.stroke();
   c.translate(x-5*end,10-4*end);c.rotate(.2*(1-a));
   path([0,0,12,-17]);path([3,-8,5,-16,11,-21,17,-22,15,-14,10,-12,13,-12,9,-9],paper,true);
   break;
  }
  case 'transfer':{
   // The two halves of the key meet and turn together.
   c.rotate(-.72+(.9*(1-b)));
   circle(-8-5*(1-a),0,6.2,gold);circle(-8-5*(1-a),0,1.5,gold,true);
   c.translate(5*(1-a),0);path([-1,0,16,0,16,6]);path([10,0,10,4]);break;
  }
  case 'dispute':{
   path([0,14,0,-14]);path([-7,14,7,14],gold);
   const tilt=.32*(1-a)-.13*(1-b);
   c.translate(0,-8);c.rotate(tilt);
   path([-15,0,15,0],gold);circle(0,0,2.3,paper,true);
   for(const x of [-11,11]){
    c.save();c.translate(x,0);c.rotate(-tilt);c.lineWidth=1.7;
    path([-6,12,0,1,6,12],paper);
    c.beginPath();c.arc(0,10,6.6,.31,Math.PI-.31);c.closePath();c.fillStyle=gold;c.fill();c.restore();
   }
   break;
  }
  case 'survey':{
   const v=[[-15,8],[-5,-6],[6,4],[15,-10]];
   for(let i=1;i<4;i++){
    const [x,y]=v[i-1],[u,z]=v[i],f=stage(.22*(i-1),.22*i+.14);
    path([x,y,x+(u-x)*f,y+(z-y)*f]);
   }
   for(const [i,[x,y]] of v.entries()){
    const f=stage(i*.22,i*.22+.22);
    layer(f,()=>{c.translate(x,y);c.rotate(Math.PI/4);c.fillStyle=gold;c.fillRect(-3,-3,6,6);});
   }
   break;
  }
  case 'law':{
   path([-14,14,4,14],gold);path([-11,11,1,11],gold);
   c.translate(13,-5);c.rotate(.53*(1-a)-.28+.28*end);
   path([0,0,-15,0]);c.fillStyle=paper;c.fillRect(-21,-7,10,14);
   path([-22,-8,-10,-8],gold);path([-22,8,-10,8],gold);break;
  }
  case 'ratification':{
   path([0,14,-11,14,-11,-14,10,-14,10,0]);
   path([-6,-7,-6+11*a,-7],gold);path([-6,-2,-6+8*a,-2],gold);
   layer(b,()=>{
    c.translate(8,7);const r=1.55-.55*b;c.scale(r,r);
    path([-3,4,-4,11,0,8,4,11,3,4],gold,true);circle(0,0,5.2,gold,true);
   });break;
  }
  case 'union':{
   const z=.44+.67*a-.11*b;
   c.translate(0,10*(1-a));c.scale(z,z);c.rotate(-.29*(1-b));
   path(star(),gold,true);layer(end,()=>{c.scale(.55,.55);path(star(),paper,true);});break;
  }
  case 'secession':{
   const v=star();
   c.scale(.88,.88);
   for(const k of [-1,1]){
    c.save();c.translate(4*k*b,0);c.rotate(k*.15*b);
    c.beginPath();c.rect(k<0?-20:0,-20,20,40);c.clip();
    path(v,k<0?paper:gold,true);c.restore();
   }
   break;
  }
  case 'land':{
   // Folded map. The two outside panels open from the central fold.
   const w=6+10*stage(0,.75),h=7+5*a;
   path([-w,-h+4,-5,-h,5,-h+4,w,-h,w,h-4,5,h,-5,h-4,-w,h,-w,-h+4]);
   layer(b,()=>{path([-5,-h,-5,h-4],gold);path([5,-h+4,5,h],gold);});
   break;
  }
  case 'rights':{
   // A perimeter closes around the remaining land.
   path([-9,6,-2,-5,3,1,6,-2,10,6,-9,6],gold);
   c.beginPath();c.arc(0,0,16,-Math.PI/2,-Math.PI/2+turn*stage(.02,.92));
   c.strokeStyle=paper;c.stroke();break;
  }
  case 'relocation':{
   circle(-14,8,3.5,paper);
   for(let i=1;i<=6;i++){
    const u=i/7,g=stage(.085*i,.085*i+.25);
    layer(g,()=>circle(-14+28*u,8-16*u-5*Math.sin(u*turn),1.6,gold,true));
   }
   layer(end,()=>circle(14,-8,4,paper,true));break;
  }
  case 'taking':{
   const x=17-9*stage(.06,.88);
   for(const k of [-1,1]){
    path([k*16,-12,k*x,-12,k*x,12,k*16,12]);
    path([k*18,0,k*(x+2),0,k*(x+6),-4,k*(x+2),0,k*(x+6),4],gold);
   }
   c.fillStyle=gold;c.fillRect(-3,-8,6,16);break;
  }
  case 'period':{
   c.rotate(Math.PI*(1-stage(.04,.75)));
   path([-10,-14,10,-14],gold);path([-10,14,10,14],gold);
   path([-8,-10,8,-10,-8,10,8,10,-8,-10]);
   path([-6,9,0,9-6*b,6,9],gold,true);break;
  }
  default:{const missing:never=kind;c.restore();return missing;}
 }
 c.restore();
}

export function drawSeal(c:Ctx,kind:MarkerKind,progress:number,opacity:number){
 if(opacity<=0)return;
 c.save();c.globalAlpha*=opacity;
 const size=.7+.3*opacity;c.scale(size,size);
 c.shadowColor='#12161470';c.shadowBlur=5;c.shadowOffsetY=2;
 c.beginPath();c.arc(0,0,sealRadius,0,turn);c.fillStyle='#212722';c.fill();
 c.shadowColor='transparent';c.strokeStyle='#fff2cb';c.lineWidth=2;c.stroke();
 c.strokeStyle='#bc9555';c.lineWidth=1.4;
 c.beginPath();c.arc(0,0,24,-Math.PI/2,-Math.PI/2+turn*ease(progress*1.6));c.stroke();
 drawEmblem(c,kind,progress);
 c.restore();
}
