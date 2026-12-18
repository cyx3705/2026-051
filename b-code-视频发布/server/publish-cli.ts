import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import type {TaskInfo,BilibiliStatusResponse} from '../contracts/publishing.js';

const {values:opts,positionals}=parseArgs({allowPositionals:true,options:{
 account:{type:'string'},folder:{type:'string'},video:{type:'string'},cover:{type:'string'},desc:{type:'string'},
 submit:{type:'boolean'},cached:{type:'boolean'},headed:{type:'boolean'},timeout:{type:'string'},port:{type:'string'}
}});
const port=Number(opts.port||process.env.NOMOS_PORT||8047);
const origin='http://127.0.0.1:'+port;
const account=encodeURIComponent(opts.account??'');
async function request<T>(path:string,body?:object):Promise<T>{
 const response=await fetch(origin+'/host/publish/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'请先启动最新的 NomosCore 宿主');
 return result;
}
async function run(){
 const local=(path?:string)=>path?resolve(process.env.INIT_CWD||process.cwd(),path):undefined;
 switch(positionals[0]||'status'){
  case 'status':return request('bilibili/status?account='+account+'&verify='+(opts.cached?'0':'1'));
  case 'logout':return request('bilibili/logout?account='+account,{});
  case 'list':return request('exports-list');
  case 'login':{
   await request('bilibili/login?headed='+(opts.headed?'1':'0')+'&timeout='+Number(opts.timeout||300000),{});
   console.log('请在 '+origin+' 控制面板的「视频发布」页扫码。');
   for(;;){
    await delay(1000);
    const status=await request<BilibiliStatusResponse>('bilibili/status');
    if(!status.loginInProgress)return status;
   }
  }
  case 'publish':{
   const {id}=await request<TaskInfo>('tasks/bilibili',{account:opts.account,folder:opts.folder,videoPath:local(opts.video),
    description:opts.desc,coverPath:local(opts.cover),isDraft:!opts.submit,headless:!opts.headed});
   console.log('Task '+id);
   for(;;){
    await delay(1000);
    const task=await request<TaskInfo>('tasks/'+id);
    if(task.state==='completed')return task.result;
    if(task.state!=='running')throw Error(task.message);
    console.log(Math.round(task.progress*100)+'% '+task.message);
   }
  }
  default:throw Error('使用 login、status、logout、list 或 publish --video <MP4> [--submit]');
 }
}
console.log(JSON.stringify(await run(),null,2));
