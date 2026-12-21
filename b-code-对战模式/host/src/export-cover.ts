import {launchChromium} from '../../../b-code-共享组件/media/host/chromium.mjs';
import type {Page} from 'playwright';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import type {
 FrameConfig,
 RenderAPI,
 ViewSettings
} from '../contracts/index.js';
import {COUNTRY_ZH_NAMES,parseBattleScript,resolveTimelineClock,scriptFactions,viewerSettingsToDefaults,type BattleScript} from '../../video/contracts/battle-script.js';
import {readBattleScriptFile} from './script-assets.js';
import {EXPORTS,ROOT,RUNTIME} from './paths.js';
import {ensureHostHandle} from './host-client.js';
import {coverPathFor4x3,findExportMedia,listExportDirectory,readExportTitle} from './export-directory.js';
import {normalizeVideoTitle} from './export-folder.js';
import {stripKindPrefix} from '../../../b-code-共享组件/media/contracts/video-form.js';
import {mergeExportView} from './export.js';
import {frontlineCoverText,frontlineCoverTimes,renderBronzeFrontlineCover,type CoverWindow} from './frontline-cover.js';
import {composeExportCovers} from './bronze-cover-art.js';
import {BATTLE_DUSK_RENDER_VIEW} from '../../video/contracts/terminator.js';

async function resolveVideoTitle(script:BattleScript|null,folderDir:string|undefined,fallback:string){
 const exported=folderDir?await readExportTitle(folderDir):undefined;
 return normalizeVideoTitle(exported??script?.meta.title??'',normalizeVideoTitle(fallback));
}

async function extractFirstFrame(videoPath:string,signal:AbortSignal):Promise<Buffer>{
 const p=spawn('ffmpeg',['-hide_banner','-loglevel','error','-ss','0','-i',videoPath,'-frames:v','1','-q:v','2','-f','image2pipe','-c:v','mjpeg','pipe:1'],{
  windowsHide:true,
  signal,
  stdio:['ignore','pipe','pipe']
 });
 const chunks:Buffer[]=[];
 p.stdout.on('data',b=>chunks.push(b));
 let err='';
 p.stderr.on('data',b=>{err=(err+b).slice(-4000);});
 const [code]=await once(p,'close');
 if(code!==0||!chunks.length)throw Error('截取视频第一帧封面失败：'+(err||'exit '+code));
 return Buffer.concat(chunks);
}

async function loadScriptForCover(folderDir?:string,scriptSource?:string):Promise<BattleScript|null>{
 if(scriptSource){
  const t=scriptSource.trim();
  if(t.startsWith('{')||t.startsWith('#')||t.startsWith('battle ')||t.startsWith('@'))return parseBattleScript(scriptSource);
  const p=existsSync(resolve(ROOT,scriptSource))?resolve(ROOT,scriptSource):resolve(scriptSource);
  if(existsSync(p))return readBattleScriptFile(p);
 }
 if(folderDir){
  const jsonFile=join(folderDir,'compiled-script.json');
  if(existsSync(jsonFile)){try{return JSON.parse(await readFile(jsonFile,'utf8')) as BattleScript;}catch{}}
  const nomosFile=join(folderDir,'compiled-script.nomos');
  if(existsSync(nomosFile)){try{return await readBattleScriptFile(nomosFile);}catch{}}
 }
 return null;
}

export interface ExportCoverResult {
 coverPath:string;
 coverPath4x3?:string;
 width:number;
 height:number;
 modeUsed:'bronze-frontline'|'first-frame';
 title:string;
 coverTime?:number;
}

/** Auto covers use a representative battle frame when the export contains a visible front. */
export async function generateExportCover(
 opts:{folder?:string;scriptSource?:string;videoPath?:string;outputPath?:string;mode?:'auto'|'first-frame';hostUrl?:string},
 signal:AbortSignal=new AbortController().signal,
 renderPage?:Page
):Promise<ExportCoverResult>{
 signal.throwIfAborted();
 let folderDir=opts.folder?resolve(EXPORTS,opts.folder):undefined;
 let videoPath=opts.videoPath?resolve(ROOT,opts.videoPath):undefined;
 if(!folderDir&&!videoPath&&!opts.scriptSource){
  const latest=(await listExportDirectory(EXPORTS,true))[0]??(await listExportDirectory(EXPORTS,false))[0];
  if(latest)folderDir=resolve(EXPORTS,latest);
 }
 if(!folderDir&&videoPath){
  const parent=dirname(videoPath);
  if(dirname(parent)===EXPORTS)folderDir=parent;
 }
 const media=folderDir?findExportMedia(folderDir):undefined;
 if(!videoPath)videoPath=media?.videoPath;
 const savedScript=folderDir?await loadScriptForCover(folderDir):null;
 const script=savedScript??await loadScriptForCover(undefined,opts.scriptSource);
 const title=await resolveVideoTitle(script,folderDir,media?.title??(videoPath?basename(videoPath,'.mp4'):'Nomos 战线推演'));
 const outPath=opts.outputPath
  ?resolve(ROOT,opts.outputPath)
  :media?.coverPath??join(RUNTIME,'covers',title+'.jpg');
 const report:undefined|{format?:CoverWindow&{view?:ViewSettings}}=folderDir&&!opts.scriptSource
  ?await readFile(join(folderDir,'render-report.json'),'utf8').then(text=>JSON.parse(text)).catch(()=>undefined)
  :undefined;
 const times=script?frontlineCoverTimes(script,report?.format??{}):[];
 const clock=script?resolveTimelineClock(times[0]??0,scriptFactions(script.meta),script.transitions,script.settlement,script.chronicles):undefined;
 const factions=clock&&(clock.activeFactions.red.length||clock.activeFactions.blue.length)?clock.activeFactions:script?.meta.factions;
 const name=(id:string|undefined)=>id?(clock?.splitEntities?.[id]?.name||COUNTRY_ZH_NAMES[id]||id):'';
 const formatSide=(ids:string[])=>name(ids[0])+(ids.length>1?' 等'+ids.length+'国':'');
 const rawNames=script?.meta.names?.length?script.meta.names:script?.meta.pair??['',''];
 const sides:[string,string]=factions?[formatSide(factions.red),formatSide(factions.blue)]:[name(rawNames[0]),name(rawNames[1])];
 const typography=frontlineCoverText(stripKindPrefix(title),sides);
 const savePair=async({wide,classic,width,height}:Awaited<ReturnType<typeof composeExportCovers>>)=>{
  signal.throwIfAborted();
  await mkdir(dirname(outPath),{recursive:true});
  const coverPath4x3=coverPathFor4x3(outPath);
  await Promise.all([
   writeFile(outPath,Buffer.from(wide.split(',')[1],'base64')),
   writeFile(coverPath4x3,Buffer.from(classic.split(',')[1],'base64')),
  ]);
  return {coverPath:outPath,coverPath4x3,width,height,title};
 };
 const firstFrame=async(page=renderPage):Promise<ExportCoverResult>=>{
  if(!videoPath||!existsSync(videoPath))throw Error('无法生成封面：未找到视频文件或剧本');
  const frame=await extractFirstFrame(videoPath,signal);
  const browser=page?undefined:await launchChromium({headless:true});
  try{
   const target=page??await browser!.newPage();
   const images=await target.evaluate(composeExportCovers,{image:'data:image/jpeg;base64,'+frame.toString('base64'),...typography});
   return {...await savePair(images),modeUsed:'first-frame'};
  }finally{await browser?.close().catch(()=>{});}
 };
 if(!script||!times.length||opts.mode==='first-frame')return firstFrame();

 const host=renderPage?undefined:await ensureHostHandle(opts.hostUrl);
 const browserArgs=process.platform==='win32'
  ?['--use-gl=angle','--use-angle=vulkan','--enable-webgl','--ignore-gpu-blocklist']
  :['--enable-webgl','--ignore-gpu-blocklist'];
 const browser=renderPage?undefined:await launchChromium({headless:true,args:browserArgs});
 try{
  const page=renderPage??await browser!.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
  if(renderPage)await page.setViewportSize({width:1920,height:1080});
  // loadVideoProject resets the solver, camera and gaze while retaining the
  // map assets and compiled shaders. Standalone covers still need a page.
  const loadPage=async()=>{
   const origin=renderPage?new URL(renderPage.url()).origin:host!.url;
   await page.goto(origin+'/?render=1&batch=1&mode=battle',{waitUntil:'domcontentloaded',timeout:30000});
   await page.waitForFunction(()=>!!(window as unknown as {nomosRender?:RenderAPI}).nomosRender,undefined,{timeout:120000});
  };
  if(!renderPage)await loadPage();
  const persistedPath=join(RUNTIME,'viewer-settings.json');
  let persistedRaw:Record<string,unknown>|null=null;
  if(existsSync(persistedPath)){try{persistedRaw=JSON.parse(await readFile(persistedPath,'utf8'));}catch{}}
  const persisted=viewerSettingsToDefaults(persistedRaw);
  const mergedView=mergeExportView(persisted.view,script?.meta.view,report?.format?.view);
  const frame:FrameConfig={
   globeAtmosphere:true,...mergedView,...BATTLE_DUSK_RENDER_VIEW,
   width:1920,height:1080,introHud:false,
    hideCornerHud:true,hideSituationHud:true,hideEventBar:true,
   layers:{borders:true,waterOverlay:true,heightOverlay:true,landscapeOverlay:true,...(mergedView.layers||{}),cities:false}
  };
  const battleFrame:FrameConfig={
   ...frame,height:1280,camera:undefined,layer:'background',frontLayer:'control',glowStyle:3,
   hideEventBar:true,regionFill:false,soloHighlight:false,highlightCountry:undefined,
   displayQuality:2,contourDetail:true,
   layers:{borders:true,cities:false,waterOverlay:true,heightOverlay:true,landscapeOverlay:true,
    trafficOverlay:false,economyOverlay:false,boundaryOverlay:false,frontfieldOverlay:false},
  };
  try{
   const render=()=>renderBronzeFrontlineCover(page,script,times,battleFrame,typography);
   const cover=await render().catch(async error=>{
    signal.throwIfAborted();
    if(!renderPage)throw error;
    await loadPage();
    return render();
   });
   if(cover)return {...await savePair(cover),modeUsed:'bronze-frontline',coverTime:cover.coverTime};
  }catch(error){
   signal.throwIfAborted();
   console.warn('战线封面回退：',error instanceof Error?error.message:String(error));
  }
  return await firstFrame(page);
 }finally{
  await browser?.close().catch(()=>{});
  await host?.close().catch(()=>{});
 }
}

