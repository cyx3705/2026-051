import {journeyTime,type JourneyFrame,type TerritoryChange} from '../contracts/journey.js';
import type {HistoricalTimeline} from '../contracts/project.js';
import {DEG,lonLatToMercator} from '../../b-code-共享组件/media/src/globe-math.js';
import type {MapState} from '../../b-code-共享组件/media/src/engine-types.js';
import type {PolitySubdivision} from '../../../2026-052-NomosCore/b-code-图引擎/src/types.js';
import type {MapLayerDrawContext} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';

type Range={first:number;count:number};
type Pulse=Range&{day:string;before?:boolean};
export type ChangeData={periods:{start:string;mesh:string;lossMesh:string}[];states:Record<string,string>;departureDays?:ReadonlySet<string>};
const smooth=(x:number)=>x*x*(3-2*x);

function activeField(frame:MapState,t:HistoricalTimeline){
 const base=frame.politySubdivision;
 return frame.regionFill&&base&&t.regionCountry===base.owner&&
  (t.landView==='changes'||t.landView==='cessions')?base:undefined;
}

// DATA-037 triangles share exact float coordinates. Cancel opposing edges
// once, so Canvas only tessellates the coast, islands and holes per frame.
function departureRings(encoded:string,day:string){
 const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 if(bytes.length%24)throw Error('领土变化三角网不完整 '+day);
 const points=new Float32Array(bytes.buffer),keys=new BigUint64Array(bytes.buffer);
 const ids=new Map<bigint,number>(),edges=new Map<number,Set<number>>();
 function id(i:number){
  const key=keys[i];
  if(!ids.has(key))ids.set(key,2*i);
  return ids.get(key)!;
 }
 for(let i=0;i<keys.length;i++){
  const a=id(i),b=id(i%3===2?i-2:i+1);
  if(a===b||edges.get(b)?.delete(a))continue;
  if(!edges.has(a))edges.set(a,new Set());
  edges.get(a)!.add(b);
 }
 const rings:Float32Array[]=[];
 for(const [start,neighbors] of edges){
  while(neighbors.size){
   let i=start;
   const ring:number[]=[];
   do{
    ring.push(points[i],points[i+1]);
    const outgoing=edges.get(i);
    const next=outgoing?.values().next().value;
    if(next===undefined)throw Error('领土变化边界未闭合 '+day);
    outgoing!.delete(next);
    i=next;
   }while(i!==start);
   rings.push(new Float32Array(ring));
  }
 }
 return rings;
}

// MODE-HISTORY-066. All overlays use film frames, independent of seek order.
// Loss brightens up to the cut. Departure also fades under the new owner.
function pulseAlpha(delta:number,fps:number,kind:TerritoryChange['kind']){
 const rise=kind==='departure'?Math.max(1,Math.round(.24*fps)):0;
 const length=Math.max(1,Math.round(1.2*fps));
 const index=kind==='loss'?-1-delta:delta+rise;
 if(index<0||index>=length)return 0;
 return index<rise?smooth((index+1)/rise):1-smooth(Math.max(0,(index/length-.32)/.68));
}

function drawPulse({ctx,project}:MapLayerDrawContext,rings:Float32Array[],x:number,y:number,alpha:number){
 const path=new Path2D();
 for(const ring of rings){
  let moved=false;
  for(let i=0;i<ring.length;i+=2){
   const p=project([x+ring[i],y+ring[i+1]]);
   if(!p)continue;
   if(!moved)path.moveTo(...p);else path.lineTo(...p);
   moved=true;
  }
  path.closePath();
 }
 ctx.save();ctx.globalCompositeOperation='source-over';ctx.globalAlpha=alpha;
 ctx.fillStyle='white';ctx.fill(path,'evenodd');ctx.restore();
}

// A registered project can highlight a change without a subdivision atlas.
// Key by the actual shot, so two events on the same day stay distinct.
export function createTerritoryEffects(t?:HistoricalTimeline){
 const changes=t?.direction?.changes;
 if(!changes?.length||!t?.shots)return;
 const starts=new Map(t.shots.flatMap(s=>s.ids.map(id=>[id,s.start] as const)));
 const pulses=changes.map(({eventId,kind,rings})=>{
  const start=starts.get(eventId);
  if(start===undefined)throw Error('领土变化未关联镜头 '+eventId);
  return {start,kind,rings:rings.map(r=>new Float32Array(r.flatMap(([lon,lat])=>{
   const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
   return [x,y];
  })))};
 });
 return (f:MapLayerDrawContext,cue?:JourneyFrame)=>{
  if(!f.state.regionFill||!cue)return;
  const frame=cue.shot.start+Math.round(cue.elapsed*t.fps);
  for(const p of pulses){
   const alpha=pulseAlpha(frame-p.start,t.fps,p.kind);
   if(alpha)drawPulse(f,p.rings,0,0,alpha);
  }
 };
}

// The old owner's stencil no longer includes a seceding state once it changes
// owner. Use the same loss mesh on both sides of the cut, below the labels
// and borders. Only the light is transient; the host supplies both colours.
export function createDepartureEffect(changes:ChangeData){
 const departures=changes.periods.filter(p=>changes.departureDays?.has(p.start)&&p.lossMesh);
 const meshes=new Map<string,Float32Array[]>();
 return (f:MapLayerDrawContext,t?:HistoricalTimeline,cue?:JourneyFrame)=>{
  if(!cue||!t?.shots)return;
  const field=activeField(f.state,t);
  if(!field)return;
  const frame=cue.shot.start+Math.round(cue.elapsed*t.fps);
  for(const {start,lossMesh} of departures){
   if(start<t.startDate||start>t.endDate)continue;
   const alpha=pulseAlpha(frame-Math.round(journeyTime(t,start)*t.fps),t.fps,'departure');
   if(!alpha)continue;
   if(!meshes.has(start))meshes.set(start,departureRings(lossMesh,start));
   const [x,y]=field.origin;
   drawPulse(f,meshes.get(start)!,x,y,alpha);
  }
 };
}

// Borrow the host's transfer ranges. Only append geometry for the film's
// brief highlights. Ordinary frames keep the host object and blend unchanged.
export function compileFlashes(source:PolitySubdivision,changes:ChangeData){
 const original=source.vertices;
 const pulses:Pulse[]=(source.transfers??[]).map(({first,count,until})=>({first,count,day:until}));
 const extra:[string,string,boolean][]=[];
 for(const {start,mesh,lossMesh} of changes.periods){
  if(typeof mesh!=='string'||typeof lossMesh!=='string')throw Error('需重新生成 DATA-037 国界差集');
  // createDepartureEffect handles the entire transition, including its lead-in.
  if(changes.departureDays?.has(start))continue;
  if(mesh)extra.push([start,mesh,false]);
  if(lossMesh)extra.push([start,lossMesh,true]);
 }
 for(const [day,mesh] of Object.entries(changes.states))if(mesh)extra.push([day,mesh,false]);
 const size=extra.reduce((n,[,s])=>n+s.length*3/4,original.byteLength);
 const vertices=extra.length?new Float32Array(size/4):original;
 if(extra.length)vertices.set(original);
 const bytes=new Uint8Array(vertices.buffer);
 let cursor=original.byteLength;
 for(const [day,mesh,before] of extra){
  const raw=atob(mesh);
  if(!raw.length||raw.length%24)throw Error('领土变化三角网不完整 '+day);
  pulses.push({first:cursor/8,count:raw.length/8,day,before});
  for(let i=0;i<raw.length;i++)bytes[cursor++]=raw.charCodeAt(i);
 }
 let timeline:HistoricalTimeline|undefined;
 // Index by film frame, not by rendered dates. Several dates can elapse
 // between consecutive frames. Random seeks and parallel exports must agree.
 const frames=new Map<number,{first:number;count:number;alpha:number}[]>();
 function schedule(t:HistoricalTimeline){
  frames.clear();timeline=t;
  const length=Math.max(1,Math.round(1.2*t.fps));
  for(const {day,first,count,before} of pulses){
   if(day<t.startDate||day>t.endDate)continue;
   const boundary=Math.round(journeyTime(t,day)*t.fps);
   for(let j=0;j<length;j++){
    const frame=before?boundary-1-j:boundary+j;
    const alpha=pulseAlpha(frame-boundary,t.fps,before?'loss':'gain');
    if(!frames.has(frame))frames.set(frame,[]);
    frames.get(frame)!.push({first,count,alpha});
   }
  }
 }
 return (t:HistoricalTimeline,cue:JourneyFrame):MapState['polityFlash']=>{
  if(!t.shots)return;
  if(t!==timeline)schedule(t);
  const ranges=frames.get(cue.shot.start+Math.round(cue.elapsed*t.fps));
  return ranges?{vertices,ranges}:undefined;
 };
}

export function createChangeOverlay(changes:ChangeData){
 let vertices:Float32Array|undefined,flash:ReturnType<typeof compileFlashes>|undefined;
 return (frame:MapState,t?:HistoricalTimeline,cue?:JourneyFrame)=>{
  if(!cue||!t?.shots)return;
  const base=activeField(frame,t);
  if(!base)return;
  if(!flash||base.vertices!==vertices){
   flash=compileFlashes(base,changes);
   vertices=base.vertices;
  }
  const pulse=flash(t,cue);
  if(pulse)frame.polityFlash=pulse;
 };
}
