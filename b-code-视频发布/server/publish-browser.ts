import {scratchDirectory,toolEnvironment} from '../../../2026-052-NomosCore/b-缓存库/index.mjs';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Readable,Writable} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';

// Use a private pipe and disposable profile. Never attach to a user's running browser.
export async function openBrowser(headless:boolean){
 const exe=process.env.NOMOS_PUBLISH_BROWSER||[
  ...[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean)
   .flatMap(dir=>['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe'].map(file=>join(dir!,file))),
  '/usr/bin/chromium','/usr/bin/google-chrome'
 ].find(existsSync);
 if(!exe||!existsSync(exe))throw Error('请用 NOMOS_PUBLISH_BROWSER 指定 Edge 或 Chrome 可执行文件');
 const profile=await mkdtemp(join(scratchDirectory(),'nomos-publish-'));
 const child=spawn(exe,['--remote-debugging-pipe','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--disable-extensions','--disable-sync','--disable-features=msEdgeFirstRunExperience',
  '--window-size=1360,900','--lang=zh-CN',...headless?['--headless=new']:[],'about:blank'],
  {env:{...process.env,...toolEnvironment()},windowsHide:headless,stdio:['ignore','ignore','ignore','pipe','pipe']});
 const input=child.stdio[3] as Writable,output=child.stdio[4] as Readable;
 let id=0,buffer='',sessionId:string|undefined,closed=false;
 const pending=new Map<number,{resolve:(value:any)=>void;reject:(error:Error)=>void}>();
 function fail(error:Error){
  closed=true;
  for(const p of pending.values())p.reject(error);
  pending.clear();
 }
 const exited=new Promise<void>(resolve=>child.once('close',()=>{fail(Error('投稿浏览器已关闭'));resolve();}));
 child.once('error',fail);
 input.once('error',fail);
 output.once('error',fail);
 output.setEncoding('utf8').on('data',part=>{
  buffer+=part;
  for(let end;(end=buffer.indexOf('\0'))>=0;){
   const message=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
   const request=pending.get(message.id);
   if(!request)continue;
   pending.delete(message.id);
   if(message.error)request.reject(Error(message.error.message));else request.resolve(message.result);
  }
 });
 function send(method:string,params:object={},session=sessionId):Promise<any>{
  if(closed)return Promise.reject(Error('投稿浏览器已关闭'));
  const key=++id;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{pending.delete(key);reject(Error(method+' 超时'));},30000);
   pending.set(key,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});
   input.write(JSON.stringify({id:key,method,params,sessionId:session||undefined})+'\0');
  });
 }
 let closing:Promise<void>|undefined;
 function close(){return closing??=dispose();}
 async function dispose(){
  if(!closed)void send('Browser.close',{},'').catch(()=>child.kill());
  const timer=setTimeout(()=>child.kill(),1200);
  await exited;clearTimeout(timer);
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
 }
 try{
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  sessionId=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId;
  await send('Emulation.setDeviceMetricsOverride',{width:1360,height:900,deviceScaleFactor:1,mobile:false});
 }catch(error){await close();throw error;}
 async function evaluate<T,A=undefined>(fn:(arg:A)=>T,arg?:A):Promise<Awaited<T>>{
  const {result,exceptionDetails}=await send('Runtime.evaluate',{expression:'('+fn.toString()+')('+JSON.stringify(arg)+')',awaitPromise:true,returnByValue:true,userGesture:true});
  if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
  return result.value;
 }
 async function waitFor(test:()=>Promise<boolean>,timeout=15000,step=''){
  const end=Date.now()+timeout;
  do{
   if(await test().catch(()=>false))return;
   if(closed)throw Error('投稿浏览器已关闭');
   await delay(200);
  }while(Date.now()<end);
  throw Error(step?`等待创作中心响应超时（${step}）`:'等待创作中心响应超时');
 }
 async function goto(url:string){
  const nav=await send('Page.navigate',{url});
  if(nav.errorText)throw Error(nav.errorText);
  await waitFor(()=>evaluate(()=>location.href!=='about:blank'&&document.readyState!=='loading'),30000,'页面加载');
 }
 async function upload(selector:string,path:string,step='上传控件'){
  await waitFor(()=>evaluate(s=>!!document.querySelector(s),selector),15000,step);
  const {root}=await send('DOM.getDocument');
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector});
  if(!nodeId)throw Error('未找到上传控件');
  await send('DOM.setFileInputFiles',{nodeId,files:[path]});
 }
 async function action(selector:string,op:'click'|'fill'|'visible',text?:string){
  return evaluate(({selector,op,text})=>{
   const el=[...document.querySelectorAll<HTMLElement>(selector)].find(node=>node.getClientRects().length&&
    (op!=='click'||!text||node.textContent?.includes(text)));
   if(!el)return false;
   if(op==='click'){if(el.matches(':disabled,[aria-disabled=true]'))return false;el.click();}
   if(op==='fill'){
    el.focus();
    if(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement){
     const proto=el instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
     Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,text);
    }else el.textContent=text??'';
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
   }
   return true;
  },{selector,op,text});
 }
 async function cookies(){
  const {cookies}=await send('Network.getCookies',{urls:['https://member.bilibili.com/','https://api.bilibili.com/','https://passport.bilibili.com/']});
  return cookies as {name:string;value:string;domain:string;path:string;expires:number;secure:boolean;httpOnly:boolean;sameSite?:string}[];
 }
 async function restore(path:string){
  const saved=JSON.parse(await readFile(path,'utf8')).cookies as Awaited<ReturnType<typeof cookies>>;
  await send('Network.setCookies',{cookies:saved.filter(c=>/(^|\.)bilibili\.com$/.test(c.domain)).map(
   ({name,value,domain,path,expires,secure,httpOnly,sameSite})=>({name,value,domain,path,secure,httpOnly,sameSite,...expires>0?{expires}:{}}))});
 }
 async function save(path:string){await writeFile(path,JSON.stringify({cookies:await cookies(),origins:[]}),{mode:0o600});}
 async function screenshot(path:string){
  const clip=await evaluate(()=>{
   const r=[...document.images].map(i=>i.getBoundingClientRect()).find(b=>b.width>=110&&b.height>=110&&b.width<=260);
   if(r)return {x:Math.max(0,r.x-16),y:Math.max(0,r.y-16),width:r.width+32,height:r.height+32,scale:1};
  });
  const {data}=await send('Page.captureScreenshot',{format:'png',clip});
  await writeFile(path,Buffer.from(data,'base64'),{mode:0o600});
 }
 async function enter(){
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
 }
 return {evaluate,waitFor,goto,url:()=>evaluate(()=>location.href),upload,action,enter,cookies,restore,save,screenshot,close,waitForTimeout:delay};
}
export type Page=Awaited<ReturnType<typeof openBrowser>>;
