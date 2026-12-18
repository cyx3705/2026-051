import {GlobeCamera,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {cachedProjection,cacheProjection,compareCurves,minimumRiverSpan,projectionKey,type Curve} from './river-labels.js';
import {riverNamesEnabled,type RiverChain,type RiverPaths} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {Camera,MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {WorkerPool} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

export interface ProjectionJob {
  sources?:(RiverChain|number)[][];
  frame:GlobeFrame;
  unit:number;
  displayQuality:number;
}
export interface PackedCurves {
  names:string[];
  values:Float64Array;
}

// Avoid cloning thousands of screen-space point objects between threads.
// All ordinates, lengths and tie-breakers stay at double precision.
export function packCurves(curves:Curve[]):PackedCurves {
  const values=new Float64Array(curves.reduce((n,c)=>n+9+4*c.line.length,0));
  let i=0;
  const names:string[]=[];
  for(const c of curves){
    names.push(c.name);
    values[i++]=c.length;values[i++]=c.span;values[i++]=c.rank;
    values[i++]=c.total;values[i++]=c.prominence;
    values[i++]=c.anchorMetres;values[i++]=c.extent;values[i++]=c.bank;values[i++]=c.line.length;
    for(const p of c.line){
      values[i++]=p.x;values[i++]=p.y;values[i++]=p.s;values[i++]=p.metres;
    }
  }
  return {names,values};
}
export function unpackCurves({names,values}:PackedCurves):Curve[]{
  let i=0;
  return names.map(name=>{
    const length=values[i++],span=values[i++],rank=values[i++],total=values[i++],prominence=values[i++];
    const anchorMetres=values[i++],extent=values[i++],bank=values[i++];
    const n=values[i++],line:Curve['line']=[];
    for(let j=0;j<n;j++)line.push({x:values[i++],y:values[i++],s:values[i++],metres:values[i++]});
    return {name,line,length,span,rank,total,prominence,anchorMetres,extent,bank};
  });
}

// Keep equal names in the same lane, in input order, including exact rank
// ties. A number refers only to the preceding set of that lane's chains.
export function partitionRivers(groups:RiverChain[][],count:number,minSpan=0){
  const parts=Array.from({length:count},()=>groups.map(()=>[] as RiverChain[]));
  groups.forEach((group,i)=>{
    for(const chain of group){
      if(Math.hypot(chain.east-chain.west,chain.north-chain.south)<minSpan)continue;
      let hash=0;
      for(let j=0;j<chain.name.length;j++)hash=Math.imul(hash,31)+chain.name.charCodeAt(j)|0;
      parts[(hash>>>0)%count][i].push(chain);
    }
  });
  return parts;
}
export function riverDelta(groups:RiverChain[][],previous:RiverChain[][]){
  const indices=new Map<RiverChain,number>();
  let i=0;
  for(const group of previous)for(const chain of group)indices.set(chain,i++);
  return groups.map(group=>group.map(chain=>indices.get(chain)??chain));
}
export function applyRiverDelta(delta:ProjectionJob['sources'],previous:RiverChain[][]){
  const byIndex=previous.flat();
  return delta.map(group=>group.map(item=>{
    if(typeof item!=='number')return item;
    if(!byIndex[item])throw Error('Missing prior river chain');
    return byIndex[item];
  }));
}

// Deterministic frames keep a single timeline. Only independent river geometry
// runs in parallel with terrain. Text metrics and collisions stay on the canvas.
export class RiverProjection {
  constructor(private readonly script='/river-label-worker.js'){}
  private workers:WorkerPool[]=[];
  private previous:RiverChain[][]=[];
  private partitions:RiverChain[][][]=[];
  private minSpan=0;
  private busy=false;
  private disabled=false;
  async prepare(paths:RiverPaths,camera:Camera,state:MapState,frame:GlobeFrame|null){
    if(this.busy||this.disabled||!frame||!riverNamesEnabled(state)||state.stillFieldView||
      !(state.globe instanceof GlobeCamera)||typeof Worker==='undefined')return;
    const sources=paths.handoff?[paths.handoff.overview,paths.handoff.detail]:[paths.chains];
    if(!sources.some(s=>s.length))return;
    const unit=state.administrativeLabelScale>0?state.administrativeLabelScale/frame.scale:1;
    const key=projectionKey(camera,state,frame,unit);
    if(sources.every(s=>cachedProjection(s,key)))return;
    // Send a superset for this octave. Workers still apply the exact cutoff
    // per frame, and a zoom across an octave refreshes the source set.
    const span=minimumRiverSpan(frame.scale,unit,frame);
    const minSpan=Math.min(span,2**Math.floor(Math.log2(span)));
    const changed=minSpan!==this.minSpan||sources.length!==this.previous.length||sources.some((s,i)=>s!==this.previous[i]);
    this.busy=true;
    try{
      if(!this.workers.length){
        const count=navigator.hardwareConcurrency>=16?4:navigator.hardwareConcurrency>=8?2:1;
        for(let i=0;i<count;i++)this.workers.push(new WorkerPool(this.script,1,{type:'module'}));
      }
      const count=this.workers.length;
      const parts=changed?partitionRivers(sources,count,minSpan):this.partitions;
      const replies=await Promise.all(this.workers.map((worker,i)=>{
        const job:ProjectionJob={frame,unit,displayQuality:state.displayQuality};
        if(changed)job.sources=riverDelta(parts[i],this.partitions[i]??[]);
        return worker.run<{groups:PackedCurves[]}>({...job});
      }));
      this.partitions=parts;
      this.minSpan=minSpan;
      this.previous=sources;
      sources.forEach((s,i)=>{
        const curves=replies.flatMap(reply=>unpackCurves(reply.groups[i]));
        if(count>1)curves.sort(compareCurves);
        cacheProjection(s,key,curves);
      });
    }catch{
      // Continue through the same local projection if workers are unavailable.
      this.dispose();
    }finally{this.busy=false;}
  }
  dispose(){
    this.disabled=true;
    for(const worker of this.workers)worker.dispose();
    this.workers=[];
    this.previous=[];
    this.partitions=[];
  }
}
