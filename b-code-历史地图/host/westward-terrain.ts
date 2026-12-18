import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {existsSync} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {delimiter,join} from 'node:path';
import {CODE,DATA} from '../../b-code-共享组件/media/host/paths.js';
import {terrainChartColumns,terrainChartRadius,terrainCharts,terrainChartStride,terrainEarthRadius,
 westwardSampleMetres,westwardTileBatchSize,westwardTileBytes,westwardTileSide} from '../contracts/westward-terrain.js';

const script = join(CODE,'host','Terrain-Prediction.py');
const modelScript = join(CODE,'host','terrain_sr_model.py');
const root = join(DATA,'高程预测');
const checkpoint = join(root,'models','feedforward-sr-v1.pt');
const python = process.platform === 'win32' ? join(root,'venv','Scripts','python.exe') : join(root,'venv','bin','python');
const cudaRuntime = join(root,'cuda-runtime');

export const westwardTerrainInputs = [
 script,
 modelScript,
 checkpoint,
 join(DATA,'高度场','field.json'),
];

const configuration = {
 charts:terrainCharts,
 chartColumns:terrainChartColumns,
 chartStride:terrainChartStride,
 chartRadius:terrainChartRadius,
 earthRadius:terrainEarthRadius,
 tileSide:westwardTileSide,
 spacing:westwardSampleMetres,
 maxBatch:westwardTileBatchSize,
};

type BinaryReply = {
 header: {
  ready?: boolean;
  error?: string;
  tiles?: number[][];
  device?: string;
  seconds?: number;
  bytes?: number;
  model?: string;
  protocol?: string;
 };
 payload: Buffer;
};

class PredictionWorker {
 private child?: ChildProcessWithoutNullStreams;
 private startup?: Promise<void>;
 private reply?: {resolve(value:BinaryReply):void; reject(error:Error):void};

 prepare(){
  if(this.startup)return this.startup;
  const startup=this.start();
  this.startup=startup;
  void startup.catch(()=>{if(this.startup===startup)this.close();});
  return startup;
 }

 private async start() {
  const hasCudaRuntime=existsSync(join(cudaRuntime,'nomos-cuda.json'));
  const env=hasCudaRuntime?{...process.env,PYTHONPATH:[cudaRuntime,process.env.PYTHONPATH].filter(Boolean).join(delimiter)}:process.env;
  const child = spawn(python,['-u',script,'--checkpoint',checkpoint,'westward-worker','--device','cuda'],
   {cwd:CODE,windowsHide:true,env});
  this.child = child;
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data',(chunk:string)=>{stderr = (stderr + chunk).slice(-3000);});
  const fail = (error:Error) => {
   if (this.child !== child) return;
   this.child = undefined;
   this.startup = undefined;
   const reply=this.reply;
   this.reply=undefined;
   reply?.reject(error);
   child.kill();
  };
  child.on('error',error=>fail(error));
  child.on('exit',code=>fail(Error(stderr.trim() || `120 米地形进程已结束 (${code})`)));
  child.stdin.on('error',error=>fail(error));

  // Binary frame parser: [uint32LE headerLen][JSON header][payload bytes]
  let buffered: Buffer = Buffer.alloc(0);
  child.stdout.on('data',(chunk:Buffer)=>{
   if (this.child !== child) return;
   buffered = buffered.length ? Buffer.concat([buffered, chunk]) : chunk;
   for (;;) {
    if (buffered.length < 4) return;
    const headerLen = buffered.readUInt32LE(0);
    if (headerLen > 1024 * 1024) { fail(Error('120 米地形进程返回了非法帧头')); return; }
    if (buffered.length < 4 + headerLen) return;
    let header: BinaryReply['header'];
    try { header = JSON.parse(buffered.subarray(4, 4 + headerLen).toString('utf8')); }
    catch { fail(Error('120 米地形进程返回了无效响应')); return; }
    const payloadLen = header.bytes ?? 0;
    const frameLen = 4 + headerLen + payloadLen;
    if (buffered.length < frameLen) return;
    const payload = payloadLen ? Buffer.from(buffered.subarray(4 + headerLen, frameLen)) : Buffer.alloc(0);
    buffered = buffered.length === frameLen ? Buffer.alloc(0) : buffered.subarray(frameLen);
    const reply = this.reply;
    this.reply = undefined;
    reply?.resolve({header, payload});
   }
  });

  const startup = await this.send(configuration);
  if (!startup?.header?.ready) { this.close(); throw Error(startup?.header?.error || '120 米地形进程未就绪'); }
 }

 async run(command:number[][]) {
  return await this.send(command);
 }

 private send(input:unknown) {
  return new Promise<BinaryReply>((resolve,reject)=>{
   if (!this.child || this.reply) { reject(Error('120 米地形进程不可用')); return; }
   this.reply={resolve,reject};
   this.child.stdin.write(JSON.stringify(input)+'\n');
  });
 }

 close() {
  const child=this.child;
  const active=!!this.reply;
  this.child=undefined;
  this.startup=undefined;
  this.reply?.reject(Error('120 米地形进程已停止'));
  this.reply=undefined;
  if(child){
   if(active)child.kill();
   else{
    child.stdin.end();
    const timer=setTimeout(()=>child.kill(),3000).unref();
    child.once('exit',()=>clearTimeout(timer));
   }
  }
 }
}

export type TerrainPriority = 'visible'|'ahead';
type TileResult = {data:Buffer;source:string;seconds?:number;batchSize?:number};
type Job = {waiters:number;visible:number;x:number;y:number;key:string;
 ready:Promise<TileResult>;resolve(result:TileResult):void;reject(error:unknown):void};

const MEMORY_CACHE_MAX_TILES = 64; // 32 MiB for 256 × 256 elevation and residual tiles.
const IDLE_TIMEOUT_MS = 600_000;    // Keep lightweight 173 MiB CUDA Graph worker warm for 10 min

export class WestwardTerrainStore {
 private worker = new PredictionWorker();
 private memoryCache = new Map<string,Buffer>();
 private pending = new Map<string,Job>();
 private active = false;
 private batchTimer?: ReturnType<typeof setTimeout>;
 private idleTimer?: ReturnType<typeof setTimeout>;
 private closed = false;

 async prepare(){
  if(this.closed)return;
  clearTimeout(this.idleTimer);
  this.idleTimer=undefined;
  try{await this.worker.prepare();}
  finally{this.schedule();}
 }

 private remember(key:string, data:Buffer){
  this.memoryCache.delete(key);
  this.memoryCache.set(key, data);
  if(this.memoryCache.size > MEMORY_CACHE_MAX_TILES){
   const oldest = this.memoryCache.keys().next().value;
   if(oldest !== undefined)this.memoryCache.delete(oldest);
  }
 }

 async get(x:number,y:number,signal:AbortSignal,priority:TerrainPriority='visible') {
  if(this.closed)throw Error('120 米地形服务正在停止');
  signal.throwIfAborted();
  const key=`${x}_${y}-120m`;
  const cached=this.memoryCache.get(key);
  if(cached?.length===westwardTileBytes){
   this.remember(key, cached);
   return {data:cached,source:'memory-cache'};
  }
  let job=this.pending.get(key);
  if(!job){
   let resolve!:Job['resolve'],reject!:Job['reject'];
   const ready=new Promise<TileResult>((accept,fail)=>{resolve=accept;reject=fail;});
   job={x,y,key,waiters:0,visible:0,ready,resolve,reject};
   this.pending.set(key,job);
  }
  const current=job;
  current.waiters++;
  if(priority==='visible')current.visible++;
  this.schedule();
  return await new Promise<TileResult>((resolve,reject)=>{
   function abort(){reject(signal.reason);}
   signal.addEventListener('abort',abort,{once:true});
   current.ready.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  }).finally(()=>{
   current.waiters--;
   if(priority==='visible')current.visible--;
  });
 }

 private schedule(){
  if(this.active||this.closed||this.batchTimer!==undefined)return;
  // Brief 4 ms coalesce window matches ~1-3 ms CUDA Graph inference latency.
  this.batchTimer=setTimeout(()=>{
   this.batchTimer=undefined;
   void this.runNext();
  },4);
 }

 private requestedJobs(){
  const jobs:[string,Job][]=[];
  for(const [key,job] of this.pending){
   if(!job.waiters){this.pending.delete(key);job.reject(new DOMException('No requesters','AbortError'));continue;}
   jobs.push([key,job]);
  }
  return jobs;
 }

 private async runNext(){
  if(this.active||this.closed)return;
  const jobs=this.requestedJobs();
  if(!jobs.length){
   this.idleTimer??=setTimeout(()=>{this.idleTimer=undefined;this.worker.close();},IDLE_TIMEOUT_MS).unref();
   return;
  }
  clearTimeout(this.idleTimer);
  this.idleTimer=undefined;
  this.active=true;
  let batch:[string,Job][]=[];
  try{
   await this.worker.prepare();
   if(this.closed)return;
   const queued=this.requestedJobs();
   const visible=queued.filter(([,job])=>job.visible>0);
   const ahead=queued.filter(([,job])=>job.visible===0);
   const nearby=ahead.filter(([,next])=>visible.some(([,current])=>
    Math.max(Math.abs(current.x-next.x),Math.abs(current.y-next.y))<=1));
   const candidates=visible.length?[...visible,...nearby]:ahead;
   batch=candidates.slice(0,westwardTileBatchSize);
   if(batch.length)await this.runBatch(batch.map(([,job])=>job));
  }catch(error){
   if(!batch.length)batch=Array.from(this.pending);
   for(const [,job] of batch)job.reject(error);
  }finally{
   for(const [key] of batch)this.pending.delete(key);
   this.active=false;
   this.schedule();
  }
 }

 private async runBatch(jobs:Job[]):Promise<void>{
  const coordinates=jobs.map(({x,y})=>[x,y]);
  const {header,payload}=await this.worker.run(coordinates);
  if(header?.error)throw Error(header.error);
  const expectedBytes = jobs.length * westwardTileBytes;
  if(header?.tiles?.length!==jobs.length||payload.length!==expectedBytes){
   throw Error('120 米地形进程返回了尺寸不匹配的瓦片');
  }
  for(let i=0;i<jobs.length;i++){
   const data = payload.subarray(i * westwardTileBytes, (i + 1) * westwardTileBytes);
   this.remember(jobs[i].key, data);
   jobs[i].resolve({
    data,
    source:header.device??'cuda-feedforward',
    seconds:header.seconds,
    batchSize:jobs.length,
   });
  }
 }

 close(){
  this.closed=true;
  clearTimeout(this.batchTimer);
  clearTimeout(this.idleTimer);
  this.worker.close();
  this.memoryCache.clear();
  for(const job of this.pending.values())job.reject(Error('120 米地形服务正在停止'));
  this.pending.clear();
 }
}
