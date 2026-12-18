import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdir,readFile,unlink,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {openBrowser,type Page} from './publish-browser.js';
import type {Video} from './publish-videos.js';
import type {BilibiliAccountInfo,BilibiliPublishConfig,BilibiliPublishResult,BilibiliStatusResponse} from '../contracts/publishing.js';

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

async function detectRiskOrCaptcha(page:Page):Promise<string|null>{
 return await page.evaluate(()=>{
  const blockers=['.geetest_panel','.geetest_popup','.bili-mini','.risk-verify'];
  for(const sel of blockers){
   const el=document.querySelector(sel) as HTMLElement|null;
   if(el&&el.offsetParent!==null)return sel;
  }
  const text=document.body.innerText||'';
  if(/请完成安全验证|短信验证|手机验证|滑动拼图/.test(text))return '安全验证提示';
  return null;
 }).catch(()=>null);
}

async function verifySubmittedArticleOnManager(page:Page,title:string):Promise<{url:string;bvid?:string;verifyStatus?:string}>{
 await page.goto('https://member.bilibili.com/platform/upload-manager/article');
 await page.waitForTimeout(3000);
 const match=await page.evaluate(targetTitle=>{
  const norm=(s:string)=>s.replace(/\s+/g,' ').trim();
  const key=norm(targetTitle).slice(0,24);
  const items=[...document.querySelectorAll('.article-list-item, .video-list-item, [class*="article-card"], [class*="list-item"]')];
  const hit=items.find(el=>norm(el.textContent||'').includes(key));
  const raw=norm((hit||document.body).textContent||'').slice(0,1500);
  const link=hit?.querySelector('a[href*="BV"]') as HTMLAnchorElement|null;
  const bv=/BV[0-9A-Za-z]{10}/.exec((link?.href||'')+' '+raw)?.[0];
  const statuses:string[]=[];
  if(/转码完成/.test(raw))statuses.push('转码完成');
  else if(/转码中/.test(raw))statuses.push('转码中');
  if(/审核中/.test(raw))statuses.push('审核中');
  else if(/已通过|已发布/.test(raw))statuses.push('已发布');
  else if(/未通过|退回/.test(raw))statuses.push('未通过');
  return{found:Boolean(hit)||raw.includes(key),bvid:bv,verifyStatus:statuses.join(' · ')||undefined};
 },title).catch(()=>({found:false,bvid:undefined,verifyStatus:undefined}));
 return{
  url:(await page.url()),
  ...(match.bvid?{bvid:match.bvid}:{}),
  verifyStatus:match.verifyStatus||(match.found?'已进入稿件管理列表':'待创作中心刷新同步')
 };
}

async function resolveLatestPublishedBvid(page:Page):Promise<string>{
 await page.goto('https://member.bilibili.com/platform/upload-manager/article');
 await page.waitForTimeout(2500);
 if((await page.url()).includes('passport.bilibili.com'))throw Error('B 站登录已失效，请重新扫码登录。');
 const bvid=await page.evaluate(()=>{
  const items=[...document.querySelectorAll('.article-list_item, .archive-item, [class*="article"]')];
  for(const el of items){
   const m=/BV[0-9A-Za-z]{10}/.exec((el.innerHTML||'')+' '+(el.textContent||''));
   if(m)return m[0];
  }
  const bodyM=/BV[0-9A-Za-z]{10}/.exec(document.body?.innerHTML||'');
  return bodyM?bodyM[0]:'';
 });
 if(!bvid)throw Error('未在 B 站稿件管理页找到可追加分P的已发布稿件 BV 号。');
 return bvid;
}


export function createBilibili(runtime:string,launch=openBrowser){
 const BILI_DIR=join(runtime,'bilibili');
const ACCOUNTS_DIR=join(BILI_DIR,'accounts');
const ACCOUNTS_INDEX=join(BILI_DIR,'accounts.json');
const BILI_QR=join(BILI_DIR,'login-qr.png');
const UPLOAD_URL='https://member.bilibili.com/platform/upload/video/frame';
const NAV_API='https://api.bilibili.com/x/web-interface/nav';


interface StoredAccountsRegistry {
 activeKey?:string;
 accounts:BilibiliAccountInfo[];
}

let activeLoginPromise:Promise<BilibiliStatusResponse>|null=null;
let activeLoginError='';
let activeLoginToken=0;
let activeLoginAbort:{aborted:boolean;closeBrowser:()=>Promise<void>}|null=null;

function stateFileForAccount(key:string){
 if(!/^[a-zA-Z0-9_-]+$/.test(key))throw Error('无效的账号标识');
 return join(ACCOUNTS_DIR,key+'.json');
}

async function readRegistry():Promise<StoredAccountsRegistry>{
 if(!existsSync(ACCOUNTS_INDEX))return{accounts:[]};
 try{
  const parsed=JSON.parse(await readFile(ACCOUNTS_INDEX,'utf8')) as StoredAccountsRegistry;
  return{activeKey:parsed.activeKey,accounts:Array.isArray(parsed.accounts)?parsed.accounts:[]};
 }catch{return{accounts:[]};}
}

async function writeRegistry(reg:StoredAccountsRegistry):Promise<void>{
 await mkdir(ACCOUNTS_DIR,{recursive:true});
 const normalized:StoredAccountsRegistry={
  ...(reg.activeKey?{activeKey:reg.activeKey}:{}),
  accounts:reg.accounts.map(a=>({...a,active:a.key===reg.activeKey}))
 };
 await writeFile(ACCOUNTS_INDEX,JSON.stringify(normalized,null,2),'utf8');
}

function buildStatusResponse(reg:StoredAccountsRegistry,lastError=activeLoginError,query?:string):BilibiliStatusResponse{
 const accounts=reg.accounts.map(a=>({...a,active:a.key===reg.activeKey}));
 const activeAccount=matchAccount({...reg,accounts},query);
 return{
  loggedIn:Boolean(activeAccount?.loggedIn),
  ...(activeAccount?{activeAccount}:{}),
  accounts,
  checkedAt:new Date().toISOString(),
  loginInProgress:Boolean(activeLoginPromise),
  qrAvailable:Boolean(activeLoginPromise&&existsSync(BILI_QR)),
  ...(lastError?{lastError}:{})
 };
}

async function fetchNavStatus(page:Page):Promise<{loggedIn:boolean;uname?:string;mid?:number}>{
 const cookies=await page.cookies();
 const hasSess=cookies.some(c=>c.name==='SESSDATA'&&c.value);
 const hasCsrf=cookies.some(c=>c.name==='bili_jct'&&c.value);
 if(!hasSess||!hasCsrf)return{loggedIn:false};
 if(!/^https:\/\/(?:member|passport)\.bilibili\.com\//.test(await page.url()))return {loggedIn:false};
 return await page.evaluate(async api=>{
  try{
   const r=await fetch(api,{credentials:'include'});
   const j=await r.json() as {code:number;data?:{isLogin?:boolean;uname?:string;mid?:number}};
   if(j.code===0&&j.data?.isLogin)return{loggedIn:true,uname:j.data.uname||'',mid:j.data.mid||0};
   return{loggedIn:false};
  }catch{return{loggedIn:false};}
 },NAV_API);
}

function matchAccount(reg:StoredAccountsRegistry,accountQuery?:string):BilibiliAccountInfo|undefined{
 const q=(accountQuery||'').trim();
 if(!q||q==='default'){
  return reg.accounts.find(a=>a.key===reg.activeKey)||reg.accounts.find(a=>a.loggedIn)||reg.accounts[0];
 }
 return reg.accounts.find(a=>a.key===q||String(a.mid||'')===q||a.uname===q);
}

async function getBilibiliQrPath():Promise<string|null>{
 if(!activeLoginPromise||!existsSync(BILI_QR))return null;
 return BILI_QR;
}

async function getBilibiliStatus(verifyRemote=false,accountQuery?:string):Promise<BilibiliStatusResponse>{
 const reg=await readRegistry();
 if(!verifyRemote||activeLoginPromise)return buildStatusResponse(reg,activeLoginError,accountQuery);
 const target=matchAccount(reg,accountQuery);
 if(!target||!existsSync(stateFileForAccount(target.key))){
  if(target){
   target.loggedIn=false;
   target.checkedAt=new Date().toISOString();
   await writeRegistry(reg);
  }
  return buildStatusResponse(reg,'',accountQuery);
 }
 const browser=await launch(true);
 try{
  await browser.restore(stateFileForAccount(target.key));
  await browser.goto(UPLOAD_URL);
  const nav=await fetchNavStatus(browser);
  target.loggedIn=nav.loggedIn;
  if(nav.uname)target.uname=nav.uname;
  if(nav.mid)target.mid=nav.mid;
  target.checkedAt=new Date().toISOString();
  if(nav.loggedIn)await browser.save(stateFileForAccount(target.key));
  await writeRegistry(reg);
  return buildStatusResponse(reg,'',accountQuery);
 }catch(e){
  return buildStatusResponse(reg,(e as Error).message,accountQuery);
 }finally{
  await browser.close().catch(()=>{});
 }
}

function startBilibiliLogin(timeoutMs=300_000,headless=true,forceRefresh=false):Promise<BilibiliStatusResponse>{
 if(activeLoginPromise&&!forceRefresh)return activeLoginPromise;
 if(activeLoginAbort){
  activeLoginAbort.aborted=true;
  void activeLoginAbort.closeBrowser().catch(()=>{});
  activeLoginAbort=null;
 }
 activeLoginPromise=null;
 activeLoginError='';
 const token=++activeLoginToken;
 const abortState:{aborted:boolean;closeBrowser:()=>Promise<void>}={aborted:false,closeBrowser:async()=>{}};
 activeLoginAbort=abortState;
 activeLoginPromise=(async()=>{
  await mkdir(ACCOUNTS_DIR,{recursive:true});
  await unlink(BILI_QR).catch(()=>{});
  const browser=await launch(headless);
  abortState.closeBrowser=async()=>{await browser.close().catch(()=>{});};
  if(abortState.aborted||token!==activeLoginToken){
   await browser.close().catch(()=>{});
   return buildStatusResponse(await readRegistry(),'');
  }
  try{
   const page=browser;
   await page.goto(UPLOAD_URL);
   const deadline=Date.now()+timeoutMs;
   while(Date.now()<deadline){
    if(abortState.aborted||token!==activeLoginToken)break;
    const nav=await fetchNavStatus(page).catch(():{loggedIn:boolean;uname?:string;mid?:number}=>({loggedIn:false}));
    if(abortState.aborted||token!==activeLoginToken)break;
    if(nav.loggedIn){
     if(!(await page.url()).startsWith('https://member.bilibili.com/platform/upload')){
      await page.goto(UPLOAD_URL).catch(()=>{});
      await page.waitForTimeout(1500);
     }
     if(abortState.aborted||token!==activeLoginToken)break;
     const key=String(nav.mid||'account-'+Date.now());
     await browser.save(stateFileForAccount(key));
     await unlink(BILI_QR).catch(()=>{});
     const reg=await readRegistry();
     const entry:BilibiliAccountInfo={
      key,
      loggedIn:true,
      mid:nav.mid,
      uname:nav.uname,
      checkedAt:new Date().toISOString(),
      active:true
     };
     const idx=reg.accounts.findIndex(a=>a.key===key||(nav.mid&&a.mid===nav.mid));
     if(idx>=0)reg.accounts[idx]=entry;else reg.accounts.unshift(entry);
     reg.activeKey=key;
     await writeRegistry(reg);
     return buildStatusResponse(reg,'');
    }
    if((await page.url()).startsWith('https://passport.bilibili.com/')){
     await page.screenshot(BILI_QR).catch(()=>{});
    }
    await new Promise(r=>setTimeout(r,1500));
   }
   if(abortState.aborted||token!==activeLoginToken)return buildStatusResponse(await readRegistry(),'');
   throw Error('B站扫码登录等待超时（'+Math.round(timeoutMs/1000)+'秒），请重新发起扫码登录。');
  }catch(e){
   if(abortState.aborted||token!==activeLoginToken)return buildStatusResponse(await readRegistry(),'');
   activeLoginError=(e as Error).message;
   throw e;
  }finally{
   await browser.close().catch(()=>{});
  }
 })().catch(error=>{
  if(token===activeLoginToken)activeLoginError=error.message;
  throw error;
 }).finally(async()=>{
  if(token===activeLoginToken){
   activeLoginPromise=null;
   activeLoginAbort=null;
   await unlink(BILI_QR).catch(()=>{});
  }
 });
 return activeLoginPromise;
}

async function logoutBilibili(accountQuery?:string):Promise<BilibiliStatusResponse>{
 const reg=await readRegistry();
 const target=matchAccount(reg,accountQuery);
 if(target){
  await unlink(stateFileForAccount(target.key)).catch(error=>{if(error.code!=='ENOENT')throw error;});
  reg.accounts=reg.accounts.filter(a=>a.key!==target.key);
  if(reg.activeKey===target.key)reg.activeKey=reg.accounts[0]?.key;
  await writeRegistry(reg);
 }else if(accountQuery)throw Error('未找到指定账号');
 activeLoginError='';
 return buildStatusResponse(await readRegistry(),'');
}

async function publishBilibiliVideo(
 video:Video,
 config:BilibiliPublishConfig,
 signal:AbortSignal,
 progress:(value:number,message:string)=>void
):Promise<BilibiliPublishResult>{
 signal.throwIfAborted();
 if(activeLoginPromise)throw Error('请先完成扫码登录');
 const reg=await readRegistry();
 const account=matchAccount(reg,config.account);
 const statePath=account?stateFileForAccount(account.key):'';
 if(!account?.loggedIn||!existsSync(statePath)){
  throw Error(config.account
   ?`未找到已登录的 B 站号「${config.account}」，请先扫码登录。`
   :'B 站登录状态缺失或已失效，请先扫码登录。');
 }


 const videoPath=video.mp4Path,folderName=video.folder,title=(config.title?.trim()||video.title).slice(0,80);
 const description=(config.description?.trim()||video.defaultDescription).slice(0,2000);
 const declaration=config.declaration??video.fixedDeclaration;
 const partition=config.partition??video.fixedPartition;
 const tags=config.tags?.length?config.tags:video.fixedTags;
 const isDraft=config.isDraft!==false;
 const appendMode=Boolean(config.appendToBvid||config.appendLatest);
 let targetBvid=config.appendToBvid?.trim()||'';
 let effectiveCoverPath=config.coverPath?resolve(config.coverPath):video.coverPath||'';
 if(!appendMode&&(!effectiveCoverPath||(!config.coverPath&&config.coverMode==='first-frame'))){
  progress(0.02,'正在截取首帧封面…');
  effectiveCoverPath=join(BILI_DIR,'first-frame.jpg');
  await writeFile(effectiveCoverPath,await extractFirstFrame(videoPath,signal));
 }
 signal.throwIfAborted();
 progress(0.05,'正在进入 B 站投稿页…');
 const page=await launch(config.headless??true);
 const abort=()=>void page.close().catch(()=>{});
 signal.addEventListener('abort',abort,{once:true});
 try{
  signal.throwIfAborted();
  await page.restore(statePath);
  if(appendMode&&!targetBvid)targetBvid=await resolveLatestPublishedBvid(page);
  await page.goto(UPLOAD_URL+(appendMode?'?type=edit&bvid='+encodeURIComponent(targetBvid):''));
  await page.waitForTimeout(3500);
  if((await page.url()).startsWith('https://passport.bilibili.com/')){
   account.loggedIn=false;
   account.checkedAt=new Date().toISOString();
   await writeRegistry(reg);
   throw Error('登录已失效，请在视频发布面板重新扫码');
  }
  const checkOrigin=async()=>{
   if(new URL(await page.url()).origin!=='https://member.bilibili.com')throw Error('未进入 B 站创作中心');
  };
  await checkOrigin();
  const previous=await page.evaluate(()=>document.querySelectorAll('.file-item').length);
  progress(0.08,'正在上传视频 '+basename(videoPath));
  await page.upload('.bcc-upload-wrapper input[type="file"]',videoPath,'视频上传控件');
  const hasFileItem=()=>page.evaluate(n=>document.querySelectorAll('.file-item').length>n,previous);
  let started=await page.waitFor(hasFileItem,8000,'等待视频任务创建').then(()=>true,()=>false);
  if(!started){
   await page.waitForTimeout(1500);
   started=await hasFileItem();
   if(!started)await page.upload('.bcc-upload-wrapper input[type="file"]',videoPath,'视频上传控件');
  }
  if(appendMode){
   await page.waitFor(()=>page.evaluate(n=>document.querySelectorAll('.file-item').length>n,previous),15000,'追加分P控件');
   if(config.partTitle)await page.action('.file-item:last-child input','fill',config.partTitle.slice(0,80));
  }else{
   await fillCreatorForm(page,{title,description,partition,tags,declaration,coverPath:effectiveCoverPath});
  }
  let uploaded=false;

  const uploadDeadline=Date.now()+45*60*1000;
  while(Date.now()<uploadDeadline){
   signal.throwIfAborted();
   const uploadState=await page.evaluate((isAppend)=>{
    const items=[...document.querySelectorAll('.file-item')];
    const targetItem=isAppend&&items.length?items[items.length-1]:null;
    const scope=targetItem||document;
    const badge=scope.querySelector('.task-status')?.textContent||'';
    const status=scope.querySelector('.file-item-content-status-text')?.textContent||'';
    const pctEl=scope.querySelector('.progress-text')?.textContent||'';
    const full=(badge+' '+status).trim();
    return{status,pctEl,failed:/上传失败|网络异常|上传取消/.test(full)?full:'',done:/上传完成|上传成功|等待审核/.test(full)||Boolean(scope.querySelector('.task-status-success'))};
   },appendMode);
   if(uploadState.failed)throw Error('B 站视频上传异常：'+uploadState.failed);
   if(uploadState.done){uploaded=true;break;}
   const pctMatch=/(\d+(?:\.\d+)?)\s*%/.exec(uploadState.pctEl||uploadState.status);
   const pct=pctMatch?Math.max(0,Math.min(1,Number(pctMatch[1])/100)):0;
   progress(0.1+0.78*pct,`正在上传 B 站视频 (${Math.round(pct*100)}%)`);
   await new Promise(r=>setTimeout(r,1200));
  }

  if(!uploaded)throw Error('上传超时，未提交');
  progress(0.92,isDraft?'正在保存 B 站草稿…':'正在提交 B 站投稿…');
  const submitSel=isDraft?'.submit-draft':'.submit-add';
  await page.waitFor(()=>page.action(submitSel,'visible'),15000,'投稿提交按钮');
  await checkOrigin();
  signal.throwIfAborted();
  if(!await page.action(submitSel,'click'))throw Error('未找到投稿按钮');
  await page.waitFor(()=>page.evaluate(()=>/\/upload-manager|draftId=/.test(location.href)||/草稿保存成功|保存草稿成功|投稿成功|提交成功|投递成功|安全验证/.test(document.body.innerText))).catch(()=>{});
  await page.waitForTimeout(1500);

  const riskBlocker=await detectRiskOrCaptcha(page);
  if(riskBlocker){
   throw Error(`B 站触发安全验证或人机校验（${riskBlocker}），已停止自动提交，请在可见浏览器完成验证后重试。`);
  }

  let finalText=await page.evaluate(()=>document.body.innerText||'');
  let finalUrl=await page.url();
  let bvidMatch=/BV[0-9A-Za-z]{10}/.exec(finalText+' '+finalUrl)||(targetBvid?[targetBvid] as unknown as RegExpExecArray:null);
  const draftMatch=/[?&]draftId=(\d+)/.exec(finalUrl);
  const effectiveDraft=!appendMode&&isDraft;
  if(effectiveDraft&&!draftMatch&&!/草稿保存成功|保存草稿成功|已保存至草稿/.test(finalText))throw Error('未确认草稿保存结果，请核对创作中心');
  let verifyStatus=effectiveDraft?'已保存草稿':undefined;

  const directSuccess=finalUrl.includes('/upload-manager')||/(?:投稿|提交|投递|修改)成功/.test(finalText);
  if(!effectiveDraft&&(!directSuccess||!bvidMatch)){
   progress(0.96,'正在核对 B 站创作中心稿件状态…');
   const verified=await verifySubmittedArticleOnManager(page,title);
   finalUrl=verified.url||finalUrl;
   if(verified.bvid&&!bvidMatch)bvidMatch=[verified.bvid] as unknown as RegExpExecArray;
   verifyStatus=verified.verifyStatus;
   if(!directSuccess&&!bvidMatch&&verified.verifyStatus==='待创作中心刷新同步')throw Error('未确认投稿结果，请核对创作中心后再试');
  }

  const result:BilibiliPublishResult={
   mode:effectiveDraft?'draft':'submitted',
   account:{key:account.key,mid:account.mid,uname:account.uname},
   ...(folderName?{folder:folderName}:{}),
   videoPath,
   coverPath:effectiveCoverPath,
   title,
   declaration,
   partition,
   tags:[...tags],
   description,
   url:finalUrl,
   ...(bvidMatch?{bvid:bvidMatch[0]}:{}),
   ...(draftMatch?{draftId:draftMatch[1]}:{}),
   ...(verifyStatus?{verifyStatus}:{}),
   submittedAt:new Date().toISOString()
  };

  result.receiptPath=video.receipt;
  await mkdir(dirname(video.receipt),{recursive:true});
  await writeFile(video.receipt,JSON.stringify(result,null,2),'utf8');
  await page.save(statePath).catch(()=>{});
  reg.activeKey=account.key;
  account.checkedAt=new Date().toISOString();
  await writeRegistry(reg);
  progress(1,isDraft?'B 站草稿保存完成':'B 站投稿提交完成');
  return result;
 }finally{
  signal.removeEventListener('abort',abort);
  await page.close();
 }
}
function close(){
 if(activeLoginAbort){
  activeLoginAbort.aborted=true;
  void activeLoginAbort.closeBrowser().catch(()=>{});
 }
}
return {getBilibiliStatus,getBilibiliQrPath,startBilibiliLogin,logoutBilibili,publishBilibiliVideo,close,loginActive:()=>!!activeLoginPromise};
}

async function fillCreatorForm(page:Page,opts:{title:string;description:string;partition:string;tags:string[];declaration:string;coverPath:string}){
 const click=(selector:string,text:string|undefined,step:string)=>page.waitFor(()=>page.action(selector,'click',text),15000,step);
 const fill=(selector:string,text:string,step:string)=>page.waitFor(()=>page.action(selector,'fill',text),15000,step);
 const title='.video-title-content input.input-val, input[placeholder*="标题"]';
 await page.waitFor(()=>page.action(title,'visible'),45000,'投稿标题框');
 await click('.cover-empty .add-text, .cover-empty-pill, .cover-empty',undefined,'添加封面按钮');
 await page.upload('.cover-editor .cover-upload input[type="file"]',opts.coverPath,'封面图片控件');
 await page.waitForTimeout(2500);
 await click('.cover-editor-button .button.submit',undefined,'封面完成按钮');
 await page.waitFor(async()=>!await page.action('.cover-editor .bcc-dialog','visible'),15000,'关闭封面弹窗');
 await fill(title,opts.title.slice(0,80),'投稿标题框');
 if(opts.declaration){
  await click('.statement-content .bcc-select input, input[placeholder*="创作声明"]',undefined,'创作声明选择框');
  await click('.bcc-option, li, span',opts.declaration,'创作声明选项');
 }
 await page.action('.auth-content .option-text','click','内容为自制');
 if(opts.partition){
  await click('.select-controller',undefined,'视频分区选择框');
  await click('.drop-list-v2-item',opts.partition,'视频分区选项');
 }
 const tag='.tag-input-wrp input.input-val, input[placeholder*="按回车键Enter创建标签"]';
 for(let i=0;i<12;i++){
  if(!await page.action('.tag-container .label-item-v2-container .label-item-v2-close, .tag-container .label-item-v2-container i','click'))break;
  await page.waitForTimeout(100);
 }
 for(const value of opts.tags){
  await fill(tag,value,'标签输入框');
  await page.enter();
  await page.waitForTimeout(150);
 }
 await fill('.ql-editor[contenteditable="true"],textarea[placeholder*="简介"]',opts.description,'简介输入框');
}
