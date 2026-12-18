import {readRenderAppearance} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {allocateExportFolder} from './export-folder.js';
import {coverPathFor4x3,exportMediaPaths} from './export-directory.js';
export {allocateExportFolder} from './export-folder.js';
import {createHostMap} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/host-map.js';
import {resolveVideoInput,stagedPayloadPath} from './video-modes.js';
import type {PreparedVideo} from './video-mode-host.js';
import {launchRenderBrowser,type Page} from './render-browser.js';
import {readFile,readdir,writeFile,rename,stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {hashFile,hashRenderInput,mapDataFingerprint,renderBundleFiles,renderIdentity} from './render-fingerprint.js';
import {createHash} from 'node:crypto';
import {resolve,join,relative} from 'node:path';
import {CORE_ROOT,DATA,EXPORTS,HOST,WEB,ROOT,COMPUTE,RUNTIME} from './paths.js';
import type {ExportConfig,RenderMusicSegment,ViewSettings} from '../contracts/index.js';
import {exportSegmentedVideo,type SegmentReport} from '../../../b-code-共享组件/server/video-export.js';
export {capWorkersForVram,calibratedWorkerCeiling,exportSegmentFrames,exportLaneCuts} from '../../../b-code-共享组件/server/video-export.js';

interface RecordFile extends SegmentReport<RenderMusicSegment> {
 identity:string;
 title:string;
 config:ExportConfig;
 format?:{start:number;duration:number;width:number;height:number;fps:number;view?:ViewSettings};
 modeId?:string;
 schemaVersion?:1;
 payloadFile?:string|null;
}
const hash=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');

async function fingerprint(inputs:PreparedVideo['fingerprint'],signal:AbortSignal){
 const values:string[]=[];
 async function walk(dir:string){
  if(!existsSync(dir))return;
  for(const entry of await readdir(dir,{withFileTypes:true})){
   signal.throwIfAborted();
   const p=join(dir,entry.name);
   if(entry.isDirectory())await walk(p);
   else{const s=await stat(p);values.push(relative(ROOT,p).replaceAll('\\','/')+':'+s.size+':'+s.mtimeMs);}
  }
 }

 for(const dir of inputs.directories??[])await walk(dir);
 const web=resolve(CORE_ROOT,'b-code-图引擎/dist/web');
 const files=[COMPUTE,resolve(HOST,'dist/export.js'),resolve(web,'../base/map-geometry-worker.js'),...inputs.files];
 values.push(await mapDataFingerprint(DATA,signal,inputs.trafficRevision));
 for(const path of await renderBundleFiles(web,WEB,files))values.push(relative(ROOT,path).replaceAll('\\','/')+':'+await hashRenderInput(path,signal));
 if(inputs.backend)values.push(inputs.backend);
 return hash(values.sort().join('\n'));
}

function definedOnly<T extends Record<string,unknown>>(obj?:T):Partial<T>{
 if(!obj)return {};
 const out:Record<string,unknown>={};
 for(const [k,v] of Object.entries(obj))if(v!==undefined)out[k]=v;
 return out as Partial<T>;
}

/** Merge display/view settings with latest webpage settings (`viewer-settings.json`) overriding stale script snapshots, while explicit call-site `configView` wins last. */
export function mergeExportView(persistedView?:ViewSettings,scriptView?:ViewSettings,configView?:ViewSettings):ViewSettings{
 const mergedLayers:Record<string,boolean>={};
 for(const view of [scriptView,persistedView,configView]){
  if(view?.layers){
   for(const [k,v] of Object.entries(view.layers))if(k!=='arrows'&&typeof v==='boolean')mergedLayers[k]=v;
  }
 }
 const baseView:ViewSettings={
  ...definedOnly(scriptView as Record<string,unknown>|undefined),
  ...definedOnly(persistedView as Record<string,unknown>|undefined),
  ...definedOnly(configView as Record<string,unknown>|undefined),
  displayQuality:configView?.displayQuality??scriptView?.displayQuality??2,
  ...(Object.keys(mergedLayers).length?{layers:mergedLayers}:{})
 };
 return baseView;
}

export async function exportVideo(url:string,config:ExportConfig,signal:AbortSignal,progress:(value:number,message:string)=>void,
 afterVideo?:(video:string,page?:Page,coverPath?:string,coverPath4x3?:string)=>Promise<void>,
 prepareCover?:(firstClip:string,folder:string,output:string,page:Page)=>Promise<{coverPath4x3?:string}>){
 const exportStarted=performance.now();
 if(config.workers!==undefined&&(!Number.isInteger(config.workers)||config.workers<1||config.workers>9))throw Error('Export workers must be an integer from 1 to 9');
 const persistedPath=join(RUNTIME,'viewer-settings.json');
 let persistedRaw:Record<string,unknown>|null=null;
 if(existsSync(persistedPath)){try{persistedRaw=JSON.parse(await readFile(persistedPath,'utf8'));}catch{}}
 const {mode,payload,sourceFile}=await resolveVideoInput(config);
 const renderUrl=url;
 const appearance=await readRenderAppearance(renderUrl,signal);
 const prepared=await mode.prepare(payload,persistedRaw,{map:createHostMap((path,init)=>fetch(new URL(path,url),init))},sourceFile);
 const {duration:scenarioDuration,fps:scenarioFps,resolution:scenarioRes}=prepared;
 const baseView=mergeExportView(prepared.persistedView,prepared.view,config.view);

 const start=config.start??0,duration=config.duration??scenarioDuration,fps=config.fps??scenarioFps,width=config.width??scenarioRes[0],height=config.height??scenarioRes[1];
 if(![start,duration,fps,width,height].every(Number.isFinite)||start<0||duration<=0||start+duration>scenarioDuration||!Number.isInteger(fps)||fps<1||fps>120||!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16||width%2||height%2||width>4096||height>4096)throw Error('Invalid export settings');

 const includeIntro=start===0&&!config.skipIntro&&prepared.includeIntro;
 const includeOutro=!config.skipOutro&&Boolean(prepared.includeOutro)&&start+duration>=scenarioDuration-1e-6;
 const {script:_script,project:_project,...jobSettings}=config;
 const inputs=await fingerprint(prepared.fingerprint,signal);
 const {folder}=await allocateExportFolder(config.output,!!config.resume,prepared.title);
 const {title,videoPath:final,coverPath:targetCover}=exportMediaPaths(folder);
 const identity=renderIdentity(mode.id,inputs,prepared.identity,
  {title,baseView,appearance,start,duration,fps,width,height,includeIntro,includeOutro,workers:config.workers});
 let timingReport:RecordFile|undefined;
 const reference=config.timingReference;
 if(typeof reference==='string'&&reference&&!/[\\/:]/.test(reference)&&!reference.startsWith('.')){
  try{
   const hint:RecordFile=JSON.parse(await readFile(join(EXPORTS,reference,'render-report.json'),'utf8'));
   const settings=hint.config;
   if(hint.completedFrames&&Array.isArray(hint.clips)&&hint.clips.every(clip=>clip&&typeof clip.file==='string')&&
      (settings.start??0)===start&&(settings.width??width)===width&&(settings.height??height)===height&&
      (settings.fps??fps)===fps)timingReport=hint;
  }catch{/* A missing or incomplete report leaves the frame-count schedule in place. */}
 }
 const recordPath=join(folder,'render-report.json');
 let record:RecordFile={identity,title,modeId:mode.id,schemaVersion:1,clips:[],config:jobSettings,format:{start,duration,width,height,fps,view:baseView}};
 try{
  const previous=JSON.parse(await readFile(recordPath,'utf8')) as RecordFile;
  if(!config.resume)throw Error('Output exists; use resume or another output name');
  if(previous.identity!==identity)throw Error('Export inputs changed; use another output name');
  record=previous;
 }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 const staged=await prepared.stage(folder,title);
 const payloadUrl=staged?new URL('/modes/battle/api/exports/'+relative(EXPORTS,stagedPayloadPath(folder,staged)).split(/[\\/]/).map(encodeURIComponent).join('/'),renderUrl).href:null;
 record.payloadFile=staged;

 const save=async()=>{await writeFile(recordPath+'.tmp',JSON.stringify(record,null,2));await rename(recordPath+'.tmp',recordPath);};
 await save();

 return exportSegmentedVideo<Page,RenderMusicSegment>({
  width,height,fps,start,duration,includeIntro,includeOutro,workers:config.workers,exportStarted,
  modeId:mode.id,identity,title,renderUrl,payloadUrl,appearance,baseView,runtime:RUNTIME,
  folder,final,targetCover,record,timingReport,save,hashFile,launchRenderBrowser,
  openLane:prepared.openLane?()=>prepared.openLane!(url):undefined,
  needsReplay:prepared.needsReplay?.bind(prepared),soundtrack:prepared.soundtrack?.bind(prepared),
  coverPathFor4x3,afterVideo,prepareCover,
 },signal,progress);
}
