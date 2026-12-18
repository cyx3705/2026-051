import type {Feature} from './north-america.js';
import type {project,Pose} from './land-geometry.js';
import type {JourneyFrame} from '../contracts/journey.js';
import type {LandView} from '../contracts/project.js';
import {DEG} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

export type BorderInk='claimed'|'shared'|'us'|'uk'|'usOffer'|'ukOffer'|'usPost'|'ukPost'|'company'|'settlers'|'settled'|'temporary';
type Border=Feature&{ink:BorderInk;start:string;until:string};
type Ctx=CanvasRenderingContext2D;
type Shape=ReturnType<typeof project>;
const usa='#084478',britain='#a13030',settled='#173e36',paper='#fff8e8';
const lineColor:Record<BorderInk,string>={
 claimed:usa,shared:'#826325',us:usa,uk:britain,usOffer:usa,ukOffer:britain,
 usPost:usa,ukPost:britain,company:'#804624',settlers:'#524235',settled,temporary:'#6b416b',
};

// The two proposed compromises never change any filled area.
export function activeBorders(rows:Feature[],date:string,mode:LandView){
 return rows.filter((r):r is Border=>!!r.ink&&r.start!<=date&&date<r.until!&&
  (mode==='frontiers'||mode==='changes'&&!r.ink.endsWith('Offer')));
}

function strokeEvidence(ctx:Ctx,b:Border,p:Shape,unit:number,selected=false){
 const {ink}=b,color=lineColor[ink],dot=b.geometry.type==='Point';
 ctx.save();
 ctx.lineJoin='round';ctx.lineCap='round';
 const weight=(selected?3.6:ink.endsWith('Post')?4:2)*unit;
 ctx.setLineDash(ink.endsWith('Offer')?[2*unit,5*unit]:
  ['uk','us','temporary'].includes(ink)&&!dot?[7*unit,4*unit]:[]);
 ctx.globalAlpha=.88;
 ctx.lineWidth=weight+2*unit;ctx.strokeStyle=paper;ctx.stroke(p.path);
 ctx.globalAlpha=1;
 ctx.lineWidth=weight;ctx.strokeStyle=color;ctx.stroke(p.path);
 if(dot){
  ctx.fillStyle=['company','settlers'].includes(ink)?paper:color;
  ctx.fill(p.path);
 }
 ctx.restore();
}

function text(ctx:Ctx,s:string,x:number,y:number,color:string,size:number){
 ctx.font='bold '+size+'px "Microsoft YaHei",sans-serif';
 ctx.lineWidth=3;ctx.strokeStyle=paper;ctx.strokeText(s,x,y);
 ctx.fillStyle=color;ctx.fillText(s,x,y);
}

export function drawBorders(ctx:Ctx,rows:Feature[],pose:Pose,width:number,height:number,
 date:string,mode:LandView,path:(feature:Feature)=>Shape,chosen?:Feature,cue?:JourneyFrame){
 if(mode!=='frontiers')return;
 const active=activeBorders(rows,date,mode);
 if(!active.length)return;
 const unit=Math.max(.75,Math.min(width/1920,height/1080));
 ctx.save();
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
 const used:number[][]=[];
 const letters:{s:string;x:number;y:number;ink:string}[]=[];
 for(const b of active){
  if(b.ink==='claimed'||b.ink==='shared')continue;
  const p=path(b);
  strokeEvidence(ctx,b,p,unit,b===chosen);
  if(!p.anchor)continue;
  const [x,cy]=p.anchor;
  const s=b.zh,half=(s.length*8+6)*unit;
  if(b!==chosen&&b.geometry.type!=='Point'&&p.span<half*2)continue;
  if(x-half<0||x+half>width||cy<0||cy>height)continue;
  if(cue&&pose.globeFrame&&cue.rows.some(r=>{
   if(!r.entry)return false;
   const [lon,lat]=r.entry.coordinates;
   const q=pose.globe.projectLonLat(lon*DEG,lat*DEG,pose.globeFrame!);
   return Math.abs(x-q.x)<half+60*unit&&Math.abs(cy-q.y)<84*unit;
  }))continue;
  const y=cy-(b.geometry.type==='Point'?17:0)*unit;
  if(b!==chosen&&used.some(([l,r,t])=>x+half>l&&x-half<r&&Math.abs(y-t)<21*unit))continue;
  used.push([x-half,x+half,y]);letters.push({x,y,s,ink:lineColor[b.ink]});
 }
 for(const {s,x,y,ink} of letters)text(ctx,s,x,y,ink,16*unit);
 ctx.restore();
}
