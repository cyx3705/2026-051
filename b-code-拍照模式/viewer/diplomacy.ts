import {nomosFont} from '../../../2026-052-NomosCore/b-code-图引擎/src/dom.js';
import {DEG,type GlobeCamera,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {diplomaticBars,relationColor,type Diplomacy,type DiplomacyMap} from '../../b-code-共享组件/media/contracts/diplomacy.js';

import {filmColumn,filmMapLeft} from '../contracts/photo-video.js';

const scoreText=(value:number)=>(value>0?'+':'')+Number(value.toFixed(1));
export function drawDiplomaticChart(ctx:CanvasRenderingContext2D,chart:Diplomacy){
 const {friendly,unfriendly}=diplomaticBars(chart);
 const right=filmColumn.width-56,stride=(right-64+40)/2,barWidth=stride-40-175-85;
 const source={fiction:'架空推演',government:'政府资料',survey:'跨国调查',thirdCountry:'第三国资料',unavailable:'缺少可比资料'}[chart.basis];
 ctx.font=nomosFont(32,600);ctx.fillStyle='#302d23';
 ctx.fillText('各国对本国的评价',64,40);
 ctx.font=nomosFont(25);ctx.textAlign='right';ctx.fillStyle='#765934';
 ctx.fillText([source,chart.year,chart.ratings.length?chart.ratings.length+' 国样本':''].filter(Boolean).join(' · '),right,40,530);
 for(const [i,group] of [friendly,unfriendly].entries()){
  const x=64+i*stride,color=i?'#ac4038':'#207256';
  ctx.textAlign='left';ctx.font=nomosFont(29,600);ctx.fillStyle=color;
  ctx.fillText(i?'最不友好':'最友好',x,83);
  if(!group.length){ctx.font=nomosFont(22);ctx.fillStyle='#786e5e';ctx.fillText('暂无符合条件的评价',x,132);}
  for(const [j,{name,score}] of group.entries()){
   const y=128+j*42;
   ctx.textAlign='left';ctx.font=nomosFont(28);ctx.fillStyle='#282c28';
   ctx.fillText(name,x,y,160);
   ctx.fillStyle='#e5dfd1';ctx.fillRect(x+175,y-9,barWidth,18);
   ctx.fillStyle=color;ctx.fillRect(x+175,y-9,barWidth*Math.abs(score)/100,18);
   ctx.textAlign='right';ctx.font=nomosFont(26,600);ctx.fillText(scoreText(score),x+stride-40,y,78);
  }
 }
 ctx.textAlign='left';ctx.font=nomosFont(24);ctx.fillStyle='#765934';
 ctx.fillText(chart.metric,64,303,267);
 const gradient=ctx.createLinearGradient(403,0,610,0);
 for(const score of [-100,0,100])gradient.addColorStop((score+100)/200,'rgb('+relationColor(score).join(',')+')');
 ctx.fillText('敌对',342,303);ctx.fillStyle=gradient;ctx.fillRect(403,295,207,16);
 ctx.fillStyle='#765934';ctx.fillText('友好',624,303);ctx.fillText('灰色未评级',right-126,303);
}

type Rect={left:number;right:number;top:number;bottom:number};
export function drawNeighbors(ctx:CanvasRenderingContext2D,globe:GlobeCamera,frame:GlobeFrame,map:DiplomacyMap,chart?:Diplomacy,marker?:Rect&{x:number;y:number;opacity:number}){
 const occupied:Rect[]=[];
 ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.font=nomosFont(35,600);ctx.lineJoin='round';ctx.lineWidth=7;ctx.strokeStyle='#fff8df';ctx.fillStyle='#212c29';
 for(const n of map.neighbors){
  const p=globe.projectLonLat(n.lon*DEG,n.lat*DEG,frame);
  if(!p.visible)continue;
  const score=chart?.ratings.find(r=>r.iso===n.iso)?.score;
  // Core already paints the appropriate administrative tier at this zoom.
  if(score===undefined)continue;
  const text=scoreText(score),half=ctx.measureText(text).width/2+9;
  const rect={left:p.x-half,right:p.x+half,top:p.y-27,bottom:p.y+27};
  if(rect.left<filmMapLeft||rect.right>ctx.canvas.width||rect.top<0||rect.bottom>ctx.canvas.height||
   occupied.some(r=>rect.left<r.right&&rect.right>r.left&&rect.top<r.bottom&&rect.bottom>r.top))continue;
  if(marker){
   // Fade labels as they approach either the callout or its pin, including
   // the gap between them when the callout is offset to the right.
   const dx=Math.max(0,rect.left-Math.max(marker.right,marker.x+28),Math.min(marker.left,marker.x-28)-rect.right);
   const dy=Math.max(0,rect.top-marker.y-28,marker.top-rect.bottom);
   ctx.globalAlpha=1-marker.opacity*Math.max(0,1-Math.hypot(dx,dy)/42);
  }
  ctx.strokeText(text,p.x,p.y);ctx.fillText(text,p.x,p.y);occupied.push(rect);
 }
 ctx.restore();
}
