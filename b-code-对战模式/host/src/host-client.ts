export const coreUrl=process.env.NOMOS_CORE_URL||process.env.NOMOS_URL||'http://127.0.0.1:8047';
export interface HostHandle {url:string;close():Promise<void>}

// The module never owns the Core process.
export async function ensureHostHandle(preferredUrl=coreUrl):Promise<HostHandle>{
 const url=new URL(preferredUrl);
 if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('需要本机 Core');
 const res=await fetch(url.origin+'/health',{signal:AbortSignal.timeout(5000)});
 const health=await res.json() as {engine:string;modes:string[]};
 if(!res.ok||health.engine!=='Nomos Core'||!health.modes.includes('battle'))throw Error('请在 NomosCore 挂载对战模块');
 return {url:url.origin,async close(){}};
}
