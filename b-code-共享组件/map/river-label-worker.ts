import {GlobeCamera} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {visibleCurves} from './river-labels.js';
import type {RiverChain} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {applyRiverDelta,packCurves,type ProjectionJob} from './river-projection.js';

const globe=new GlobeCamera();
let sources:RiverChain[][];
self.onmessage=({data}:MessageEvent<ProjectionJob&{id:number}>)=>{
  const {id,frame,unit,displayQuality}=data;
  try{
    if(data.sources)sources=applyRiverDelta(data.sources,sources??[]);
    if(!sources)throw Error('Missing river geometry');
    const camera={x:frame.camMercX,y:frame.camMercY,scale:frame.scale};
    const state={globe,width:frame.width,height:frame.height,displayQuality};
    const groups=sources.map(s=>packCurves(visibleCurves(s,camera,state,frame,unit)));
    self.postMessage({id,groups},{transfer:groups.map(group=>group.values.buffer)});
  }catch(error){self.postMessage({id,error:String(error)});}
};
