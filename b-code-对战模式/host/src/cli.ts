import type {TaskInfo} from '../contracts/index.js';
import {coreUrl,ensureHostHandle} from './host-client.js';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {basename,dirname,resolve} from 'node:path';
import {ROOT,EXPORTS} from './paths.js';
import {readScriptInput} from './script-input.js';
import {readBattleScriptFile} from './script-assets.js';
import {replayTerritories} from '../../video/contracts/territory-replay.js';
import {directorAtlas} from '../../video/host/director-territories.js';
import {anchorVideoInput} from './video-modes.js';
import {validateBattleScript} from '../../video/contracts/script-validation.js';
const action=process.argv[2]||'status',args=process.argv.slice(3),value=(key:string,fallback:string)=>{const i=args.indexOf(key);return i<0?fallback:args[i+1];},hasFlag=(key:string)=>args.includes(key),url=hasFlag('--port')?'http://127.0.0.1:'+Number(value('--port','8047')):coreUrl;
function callerPath(input:string){
 if(!input||input.startsWith('--'))throw Error('Missing input path');
 const paths=[resolve(process.env.INIT_CWD||process.cwd(),input),resolve(input),resolve(ROOT,input)];
 return paths.find(path=>existsSync(path))??paths[0];
}
if((action==='export'||action==='compile')&&(hasFlag('--help')||hasFlag('-h'))){
 console.log(`用法：npm run ${action} -- --script <剧本.nomos 或 .json> [选项]
  --start <秒>        正片起点，默认 0
  --duration <秒>     正片时长，${action==='export'?'默认 10 秒；整片可用 compile':'默认取剧本总时长'}。截取中段时同时指定起点和时长
  --width / --height  像素尺寸，16 至 4096 的偶数，默认取剧本设置
  --fps <整数>        帧率 1 至 120，默认取剧本设置
  --workers <整数>    设置并行路数上限（1 至 9），宿主按可用内存自动分配
  --skip-intro        从 0 秒开始时跳过片头
  --no-cover          只导出视频
  --output <标题>     统一视频标题，决定目录、成片、封面与投稿名称
  --resume            搭配 --output <已有目录>，继续相同输入及设置的中断任务
  --project <JSON文件> 读取含 modeId、schemaVersion 和 payload 的视频项目
  --config <JSON文件> 从文件读取整套导出设置，可另用 --script 或 --project 指定输入
  --port <端口>       本机宿主端口，默认 8047
成功后打印同名 MP4 路径。分段帧数、耗时和渲染页编号见同目录 render-report.json。`);
 process.exit(0);
}
if(action==='validate:script'){
 const result=validateBattleScript(await readScriptInput({scriptPath:callerPath(value('--script',''))}));
 console.log(JSON.stringify(result));
 if(!result.ok)process.exitCode=1;
}
else if(action==='status'){console.log((await ensureHostHandle(url)).url);}
else if(action==='prepare:territory'){
 await ensureHostHandle(url);
 const path=callerPath(value('--script',''));
 const script=await readBattleScriptFile(path,{requireAssets:true});
 if(script.settlement?.topology||script.transitions?.some(t=>t.settlement?.topology)){
  const {codeFor,load}=await directorAtlas(url);
  await replayTerritories(script.transitions??[],script.settlement,codeFor,load);
 }
 console.log('剧本所需行政底图已就绪');
}
else if(action==='export'||action==='compile'){
 await ensureHostHandle(url);
 const configFile=hasFlag('--config')?callerPath(value('--config','')):undefined;
 const config:Record<string,any>=configFile?JSON.parse((await readFile(configFile,'utf8')).trimStart()):{
  ...(hasFlag('--start')?{start:Number(value('--start','0'))}:{}),
  ...(hasFlag('--duration')?{duration:Number(value('--duration','10'))}:action==='export'?{duration:Number(value('--duration','10'))}:{}),
  ...(hasFlag('--width')?{width:Number(value('--width','1920'))}:{}),
  ...(hasFlag('--height')?{height:Number(value('--height','1080'))}:{}),
  ...(hasFlag('--fps')?{fps:Number(value('--fps','60'))}:{}),
  ...(hasFlag('--workers')?{workers:Number(value('--workers',''))}:{}),
  ...(hasFlag('--skip-intro')?{skipIntro:true}:{}),
  ...(hasFlag('--output')?{output:value('--output','')}:{}),
  resume:hasFlag('--resume')
 };
 if(!config||typeof config!=='object'||Array.isArray(config))throw Error('Invalid export configuration');
 if(hasFlag('--no-cover'))config.generateCover=false;
 if(hasFlag('--script')&&hasFlag('--project'))throw Error('Specify either --project or --script');
 if(hasFlag('--script')||hasFlag('--project')){
  const isProject=hasFlag('--project');
  const rawPath=value(isProject?'--project':'--script','');
  const resolved=callerPath(rawPath);
  if(!existsSync(resolved))throw Error('Script file not found: '+rawPath);
  if(dirname(dirname(resolved))===EXPORTS)config.timingReference=basename(dirname(resolved));
  delete config.project;delete config.script;
  config[isProject?'project':'script']=resolved;
 }else if(configFile){
  const input=anchorVideoInput(config,dirname(configFile));
  delete config.project;delete config.script;Object.assign(config,input);
 }
 if(config.project===undefined&&config.script===undefined)throw Error('请用 --script、--project 或 --config 提供剧本');
 const response=await fetch(url+'/modes/battle/api/tasks/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(config)});const task=await response.json() as {id:string};if(!response.ok)throw Error(JSON.stringify(task));console.log('Task '+task.id);
 let readFailures=0;
 for(;;){
  await new Promise(r=>setTimeout(r,1000));
  let current:TaskInfo;
  try{
   const status=await fetch(url+'/modes/battle/api/tasks/'+encodeURIComponent(task.id),{signal:AbortSignal.timeout(10000)});
   if(!status.ok)throw Error('Export status HTTP '+status.status);
   current=await status.json() as TaskInfo;
   readFailures=0;
  }catch(error){
   if(++readFailures>=5)throw Error('Cannot read export status for '+task.id,{cause:error});
   continue;
  }
  console.log(Math.round(current.progress*100)+'% '+current.message);
  if(current.state==='completed'){console.log((current.result as {videoPath?:string}|undefined)?.videoPath??current.output);break;}
  if(current.state==='failed'||current.state==='cancelled')throw Error(current.message);
 }
}else throw Error('Use status, export, compile, prepare:territory, validate:script');
