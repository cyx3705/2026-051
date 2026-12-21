import {apiFetch} from '../../../../2026-052-NomosCore/b-code-图引擎/src/api.js';
import {isTrafficRevision} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
export interface EuropeFrontField{width:number;height:number;bounds:number[];values:Float32Array;trafficWeight?:Float32Array}
export async function currentTrafficRevision(fetcher=apiFetch):Promise<string|undefined>{
 const response=await fetcher('/_engine/transport/latest.json');
 if(response.status===404)return;
 if(!response.ok)throw Error('读取交通场版本失败');
 const {revision}=await response.json();
 if(!isTrafficRevision(revision))throw Error('交通场版本无效');
 return revision;
}
export async function computeFrontField(bounds:number[],width:number,height:number,fetcher=apiFetch,trafficRevision?:string,landscapeModel:0|1=1,field:'mobility'|'frontTemperature'='mobility'):Promise<EuropeFrontField>{
 const q=new URLSearchParams({x0:String(bounds[0]),y0:String(bounds[1]),x1:String(bounds[2]),y1:String(bounds[3]),width:String(width),height:String(height)});
 if(field==='frontTemperature')q.set('field',field);
 if(landscapeModel===0)q.set('landscape','0');
 if(trafficRevision)q.set('traffic',trafficRevision);
 const withTraffic=field==='mobility'&&!!trafficRevision;
 if(withTraffic)q.set('withTraffic','1');
 const r=await fetcher('/modes/battle/api/compute-frontline-field?'+q);
 if(!r.ok)throw Error('战线场实时计算失败: '+await r.text());
 const data=await r.arrayBuffer();
 const n=width*height;
 if(data.byteLength!==n*4*(withTraffic?2:1))throw Error('战线场计算尺寸不匹配');
 return{width,height,bounds:[...bounds],values:new Float32Array(data,0,n),
  trafficWeight:withTraffic?new Float32Array(data,n*4,n):undefined};
}
