import {EventFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-frame.js';
import {withHorizonFade} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-projection.js';
import {drawMapPanel,font,ink,paper,muted,gold,line,panelMargins} from './map-panel.js';
import type {ControlLegend} from './north-america.js';
import {eventLetters,type JourneyFrame} from '../contracts/journey.js';
import {eventMoment} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-time.js';
import {drawLetterPin,drawEventSymbol} from '../../../2026-052-NomosCore/b-code-图引擎/src/event-symbols.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import {sidebarAt,type HistorySidebar,type SidebarEvent,type SidebarFlag} from '../contracts/history-sidebar.js';
import {drawWestwardFlag} from './westward-context.js';
import {flagImage} from './sidebar-assets.js';
import {DEG,lonLatToMercator,type GlobeCamera,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

type Context=CanvasRenderingContext2D;
const panelWidth=588,header=78,keyHeight=58,contextHeight=196,baseHeight=header+contextHeight+keyHeight+eventLetters.length*228+12;
const clamp=(x:number,a=0,b=1)=>Math.max(a,Math.min(x,b));
const ease=(x:number)=>{const t=clamp(x);return t*t*(3-2*t);};

// A letter stays in place for three steps. Change the words in place,
// with a single midpoint for the old and new pin, even on a reverse seek.
export function eventSlots(cue:JourneyFrame){
 const changing=cue.shot.phase==='read'&&cue.rows.length>1;
 const duration=Math.min(cue.outgoing ? 1.2 : .8,(cue.elapsed+cue.remaining)*.75);
 const phase=changing&&duration>0?clamp(cue.elapsed/duration):1;
 const split=cue.outgoing ? .36 : 0;
 const previous=phase<split?cue.outgoing:undefined;
 const enter=clamp((phase-split)/(1-split));
 const leave=previous?1-ease(phase/split):0;
 return cue.rows.map((current,i)=>{
  const shot=i===0&&previous?previous:current;
  const slot=shot.entry?.pin?.slot??i;
  const opacity=i!==0?1:previous?leave:ease(enter/.86);
  const detailOpacity=i!==0?1:previous?leave:ease((enter-.12)/.88);
  const badgeOpacity=i===0&&!cue.outgoing?opacity:1;
  const emphasis=i===0?ease(enter):i===1?1-ease(phase/.85):0;
  // The seal belongs to this reading only. Its clock starts when the old
  // text leaves, even for two consecutive readings on the same date.
  const kind=shot.entry?.pin?.kind;
  const delay=duration*split;
  const motion=kind&&shot===cue.shot&&shot.phase==='read'
   ?eventMoment(cue.elapsed,delay,cue.elapsed+cue.remaining-delay,'pin'):undefined;
  const progress=motion?.animT??(shot===cue.shot?0:1),seal=motion?.alpha??0;
  return {shot,slot,letter:eventLetters[slot],opacity,detailOpacity,badgeOpacity,emphasis,kind,progress,seal};
 }).sort((a,b)=>a.slot-b.slot);
}
type Item=ReturnType<typeof eventSlots>[number];

const introWidth=276;
const introCache=new WeakMap<Context,{text:string;lines:string[];size:number}>();

// MODE-HISTORY-048. At most two breaks. Measure at the design size and
// prefer balanced lines ending at punctuation over a very short last line.
export function sidebarLines(ctx:Pick<Context,'measureText'>,text:string){
 const chars=[...text],widths=[0];
 for(const c of chars)widths.push(widths.at(-1)!+ctx.measureText(c).width);
 const total=widths.at(-1)!,n=chars.length;
 if(total<=introWidth)return [text];
 function penalty(i:number){
  const left=chars[i-1],right=chars[i];
  if(/[《“（「【『(]/.test(left)||/[，。、！？）》；：”」】』,.!?:;)]/.test(right))return 1e6;
  if(/[A-Za-z0-9]/.test(left)&&/[A-Za-z0-9]/.test(right))return 20000;
  return /[，。、！？；：”\s]/.test(left)?0:600;
 }
 let best=Infinity,cuts:number[]=[];
 const count=Math.min(n,total<=introWidth*2?2:3),target=total/count;
 if(count===1)return [text];
 const cost=(width:number)=>(width-target)**2+12*Math.max(0,width-introWidth)**2;
 const penalties=chars.map((_,i)=>i?penalty(i):0);
 for(let i=1;i<=n-count+1;i++){
  const first=cost(widths[i])+penalties[i];
  if(count===2){
   const score=first+cost(total-widths[i]);
   if(score<best){best=score;cuts=[i,n];}
   continue;
  }
  for(let j=i+1;j<n;j++){
   const score=first+cost(widths[j]-widths[i])+penalties[j]+cost(total-widths[j]);
   if(score<best){best=score;cuts=[i,j,n];}
  }
 }
 return cuts.map((end,i)=>chars.slice(cuts[i-1]??0,end).join('').trim()).filter(Boolean);
}

export function drawSidebarText(ctx:Context,text:string,x:number,y:number){
 let layout=introCache.get(ctx);
 if(layout?.text!==text){
  ctx.font=font(22);
  const lines=sidebarLines(ctx,text);
  const width=Math.max(introWidth,...lines.map(line=>ctx.measureText(line).width));
  layout={text,lines,size:22*introWidth/width};
  introCache.set(ctx,layout);
 }
 ctx.textBaseline='middle';ctx.font=font(layout.size);ctx.fillStyle=ink;
 layout.lines.forEach((line,i)=>ctx.fillText(line,x,y+i*32,introWidth));
}

export function eventLines(ctx:Pick<Context,'measureText'>,text:string){
 const rows:string[]=[];
 let line='';
 const close=/[，。、！？）》；：”]/;
 for(const c of text){
  // Reserve one full em for a closing mark that belongs to this line.
  if(line&&ctx.measureText(line+c).width>panelWidth-60-23&&!close.test(c)){
   const tail=/[《“（]$/.test(line)?line.slice(-1):'';
   rows.push(line.slice(0,line.length-tail.length));line=tail;
  }
  line+=c;
 }
 if(line)rows.push(line);
 if(rows.length>1&&rows.at(-1)!.length<=3){
  const i=rows.length-2;
  let cut=rows[i].length-4;
  while(cut>1&&close.test(rows[i][cut]))cut--;
  if(cut>1){rows[i+1]=rows[i].slice(cut)+rows[i+1];rows[i]=rows[i].slice(0,cut);}
 }
 return rows;
}

function mark(ctx:Context,letter:string,size:number){
 ctx.save();ctx.font=font(size,700);ctx.textAlign='center';ctx.textBaseline='alphabetic';
 const m=ctx.measureText(letter);
 ctx.fillText(letter,0,(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2);
 ctx.restore();
}

function pins(ctx:Context,items:Item[],globe:GlobeCamera,frame:GlobeFrame,scale:number,right:number,h:number){
 for(const {shot,letter,opacity,kind,progress,seal} of items){
  if(!shot.entry||!opacity)continue;
  const [lon,lat]=shot.entry.coordinates;
  const q=withHorizonFade(globe.projectLonLat(lon*DEG,lat*DEG,frame));
  if(!q.visible||q.x<0||q.x>right*scale||q.y<0||q.y>h*scale)continue;
  drawLetterPin(ctx,[q.x/scale,q.y/scale],{kind,opacity:opacity*q.limb,progress,seal,angle:shot.entry.pin?.angle??0},
   ()=>mark(ctx,letter,25));
 }
}

function row(ctx:Context,item:Item,rowHeight:number,edits?:SidebarEvent[]){
 const {shot:s,letter,opacity,detailOpacity,badgeOpacity,emphasis,slot}=item;
 if(!badgeOpacity)return;
 const edit=edits?.find(e=>e.id===s.ids[0]&&e.date===s.date);
 ctx.save();
 ctx.translate(0,rowHeight*slot);
 ctx.beginPath();ctx.rect(0,0,panelWidth,rowHeight);ctx.clip();
 const alpha=ctx.globalAlpha;
 ctx.globalAlpha=alpha*badgeOpacity;
 if(emphasis){
  ctx.fillStyle='rgba(140,107,50,'+emphasis*.10+')';ctx.fillRect(0,0,panelWidth,rowHeight);
  ctx.fillStyle='rgba(140,107,50,'+emphasis+')';ctx.fillRect(9,0,3,rowHeight);
 }
 ctx.fillStyle=line;ctx.fillRect(26,rowHeight-1,panelWidth-52,1);
 ctx.save();ctx.translate(48,37);
 ctx.fillStyle=ink;ctx.fillRect(-18,-18,36,36);
 ctx.fillStyle='rgba(140,107,50,'+emphasis+')';ctx.fillRect(-18,-18,36,36);
 ctx.strokeStyle='#ddc593';ctx.lineWidth=1;ctx.strokeRect(-15,-15,30,30);
 ctx.fillStyle=paper;mark(ctx,letter,21);ctx.restore();
 ctx.globalAlpha=alpha*opacity;
 if(item.kind){
  ctx.save();ctx.translate(panelWidth-46,37);ctx.scale(.82,.82);
  ctx.globalAlpha*=.76+.24*emphasis;
  drawEventSymbol(ctx,item.kind,{inkOnly:true,radius:18});ctx.restore();
 }
 ctx.fillStyle=ink;ctx.font=font(27,700);
 ctx.fillText(edit?.title??s.heading,82,37,panelWidth-(item.kind?156:112));
 const detail=edit?.detail??s.entry?.detail;
 if(detail&&detailOpacity){
  ctx.globalAlpha=alpha*detailOpacity;
  ctx.font=font(23);ctx.fillStyle='#403f37';
  const lines=eventLines(ctx,detail);
  const leading=Math.min(33,(rowHeight-100)/Math.max(1,lines.length-1));
  lines.forEach((text,n)=>ctx.fillText(text,30,78+n*leading,panelWidth-60));
 }
 ctx.restore();
}

export function eventPanelLayout(width:number,height:number,panelTop?:number){
 const scale=Math.min(width/1920,height/1080);
 // Match the shared HUD margins at the film resolution and leave the editor dock clear.
 const {side,vertical:top}=panelMargins(width);
 const room=(panelTop??height)-2*top;
 const k=clamp(room/scale/baseHeight,.36,1);
 const margin=panelTop===undefined?side:76;
 return {scale,k,top,height:Math.max(room,scale*k*baseHeight),left:width-margin-panelWidth*k*scale};
}
export function drawSidebarFlag(ctx:Context,flag:SidebarFlag){
 ctx.save();
 if(flag.kind==='us'){
  drawWestwardFlag(ctx,flag.rows,flag.stripes);
 }else if(flag.kind==='image'){
  const image=flagImage(flag);
  const k=Math.min(228/image.width,120/image.height),w=image.width*k,h=image.height*k;
  ctx.drawImage(image,(228-w)/2,(120-h)/2,w,h);
 }else{
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=gold;
  ctx.font=font(52,700);ctx.fillText(flag.title,114,41,228);
  ctx.font=font(23);ctx.fillText(flag.caption,114,92,228);
 }
 ctx.restore();
}
export function drawJourney(ctx:Context,t:HistoricalTimeline,cue:JourneyFrame,globe:GlobeCamera,frame:GlobeFrame,
 width:number,height:number,events:boolean,polity:boolean,legend:ControlLegend,panelTop?:number,sidebar:HistorySidebar|undefined=t.sidebar,
 pass=new EventFrame('project',{eventsOverlay:events})){
 events=events&&pass.source==='project'&&pass.opacity>0;
 // The editor has a permanent legend in its lower-right controls.
 const editing=panelTop!==undefined;
 if(editing&&!events)return;
 const layout=eventPanelLayout(width,height,panelTop);
 const {scale,k,left}=layout;
 const showKey=!editing&&polity&&legend.length>0&&(t.landView==='changes'||t.landView==='cessions');
 const context=events&&sidebar?sidebarAt(sidebar,cue.date):undefined;
 const top=header+(context?contextHeight:0),footer=showKey?keyHeight:0;
 const total=events?layout.height/(scale*k):top+footer+12;
 const body=total-top-footer-12;
 const panelY=events?layout.top:height-layout.top-total*scale*k;
 const items=events?eventSlots(cue).filter(({shot,kind})=>{
  if(!shot.entry)return true;
  const [lon,lat]=shot.entry.coordinates;
  const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
  return !!pass.submit('project',{id:shot.ids[0],occurrence:shot.start,kind,style:'pin',anchor:[x,y]});
 }):[];
 ctx.save();ctx.scale(scale,scale);
 ctx.textBaseline='middle';ctx.textAlign='left';
 if(events){
  ctx.save();ctx.globalAlpha*=pass.opacity;
  pins(ctx,items,globe,frame,scale,left/scale,height/scale);
  ctx.restore();
 }
 ctx.translate(left/scale,panelY/scale);ctx.scale(k,k);
 drawMapPanel(ctx,panelWidth,total);
 ctx.font=font(34,700);ctx.fillStyle=ink;ctx.fillText(sidebar?.title??t.title,30,45,280);
 ctx.font=font(22);ctx.textAlign='right';ctx.fillStyle=muted;
 ctx.fillText(sidebar?.label??'领土变迁',panelWidth-30,46,224);ctx.textAlign='left';
 ctx.fillStyle=line;ctx.fillRect(30,77,panelWidth-60,1);
 if(context){
  ctx.save();ctx.translate(30,header+contextHeight/2);
  const {flag,period}=context;
  if(flag){ctx.save();ctx.translate(0,-60);drawSidebarFlag(ctx,flag);ctx.restore();}
  if(period){
   ctx.font=font(27,700);ctx.fillStyle=gold;ctx.fillText(period.title,252,-49,276);
   drawSidebarText(ctx,period.text,252,-6);
  }
  ctx.restore();
 }
 if(showKey){
  ctx.save();ctx.translate(0,top+body);
  if(events){ctx.fillStyle=gold;ctx.fillRect(10,-1,panelWidth-20,1);}
  ctx.font=font(22);ctx.strokeStyle=line;ctx.lineWidth=1;
  for(const [i,[color,name]] of legend.entries()){
   const x=32+i*194;
   ctx.fillStyle=color;ctx.fillRect(x,19,25,18);ctx.strokeRect(x,19,25,18);
   ctx.fillStyle=ink;ctx.fillText(name,x+34,28,125);
  }
  ctx.restore();
 }
 if(events){
  ctx.fillStyle=gold;ctx.fillRect(10,top-1,panelWidth-20,1);
  ctx.save();ctx.beginPath();ctx.rect(9,top,panelWidth-18,body);ctx.clip();
  ctx.translate(0,top);
  ctx.globalAlpha*=pass.opacity;
  for(const item of items)row(ctx,item,body/eventLetters.length,sidebar?.events);
  ctx.restore();
 }
 ctx.restore();
}
