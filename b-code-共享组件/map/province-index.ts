import type {PolityNames} from './polity-names.js';

export type Province=[x:number,y:number,span:number,en:string,zh:string,rings:string];
export type PointLabels=PolityNames&{readonly provinces:readonly Province[]};

export async function loadPointLabels(request:typeof fetch):Promise<PointLabels>{
 const result=await request('/_engine/regions/labels');
 if(!result.ok)throw Error('归属场名称读取失败 '+result.status);
 const labels:PointLabels=await result.json();
 if(!Array.isArray(labels.provinces)||!labels.provinces.length||!labels.territoryNames||!labels.historicalNames)
  throw Error('归属场名称不完整');
 return labels;
}
