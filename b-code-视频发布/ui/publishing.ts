import {callTool} from '../../b-code-共享组件/contracts/tool-client.js';
import {publishCommands as tools} from '../contracts/publishing.js';
import type {BilibiliStatusResponse,ExportFolderSummary,TaskInfo} from '../contracts/publishing.js';

export function mountPublishing(home:HTMLElement,tell:(message:string)=>void){
function node<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string,className?:string){const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;}
function section(parent:HTMLElement,title:string){const s=node('section',undefined,'card');s.append(node('h2',title));parent.append(s);return s;}
const bilibiliHome=section(home,'B站网页自动投稿');
const biliAccountLine=node('p','正在检查 B 站登录态…','status');
const biliQr=document.createElement('img');biliQr.alt='B站扫码登录';biliQr.hidden=true;biliQr.style.cssText='display:block;max-width:220px;border:1px solid var(--line);border-radius:6px;margin:8px 0';
const biliLoginBtn=node('button','生成 B 站登录二维码'),biliVerifyBtn=node('button','刷新登录态'),biliLogoutBtn=node('button','退出当前号');biliLogoutBtn.hidden=true;
let biliLoginStarting=false;
const biliAuthRow=node('div',undefined,'row');biliAuthRow.append(biliLoginBtn,biliVerifyBtn,biliLogoutBtn);
const biliForm=node('div',undefined,'fields');
function makeInputField(label:string,el:HTMLElement){const w=node('label',undefined,'field');const cap=node('div',undefined,'label');cap.append(node('span',label));w.append(cap,el);biliForm.append(w);}
const biliAccountSel=document.createElement('select');
makeInputField('已登录的 B 站号',biliAccountSel);
const biliFolderSel=document.createElement('select'),biliRefreshFolders=node('button','刷新视频列表');
const biliFolderWrap=node('div',undefined,'row');biliFolderSel.style.flex='1';biliFolderSel.style.minWidth='0';biliFolderWrap.append(biliFolderSel,biliRefreshFolders);
makeInputField('选择已导出的成片',biliFolderWrap);
const biliFixedInfo=node('p','正在读取成片…','status');
const biliTitleIn=document.createElement('input');biliTitleIn.type='text';biliTitleIn.readOnly=true;biliTitleIn.placeholder='由统一表单锁定';
makeInputField('投稿标题（锁定）',biliTitleIn);
const biliCoverIn=document.createElement('input');biliCoverIn.type='text';biliCoverIn.readOnly=true;biliCoverIn.placeholder='使用对齐封面';
makeInputField('视频封面（锁定）',biliCoverIn);
const biliDescIn=document.createElement('textarea');biliDescIn.rows=4;biliDescIn.placeholder='可编辑视频简介';
makeInputField('简介',biliDescIn);
const biliDraftBtn=node('button','保存为 B 站草稿'),biliSubmitBtn=node('button','立即投稿发布'),biliCancelBtn=node('button','取消投稿');biliCancelBtn.hidden=true;
const biliActionRow=node('div',undefined,'row');biliActionRow.append(biliDraftBtn,biliSubmitBtn,biliCancelBtn);
const biliTaskLine=node('p',undefined,'status');
bilibiliHome.append(biliAccountLine,biliQr,biliAuthRow,biliFixedInfo,biliForm,biliActionRow,biliTaskLine);
let biliTask:TaskInfo|undefined,biliTimer:ReturnType<typeof setTimeout>|undefined,biliStarting=false;
let biliStatus:BilibiliStatusResponse|undefined,exportFolders:ExportFolderSummary[]=[],lastQrAt=0;
function paintBili(){
 if(biliStatus){
  const cur=biliStatus.activeAccount;
  const prevAcc=biliAccountSel.value;
  biliAccountSel.replaceChildren();
  const validAccs=biliStatus.accounts.filter(a=>a.loggedIn);
  if(validAccs.length===0){
   const opt=document.createElement('option');opt.value='';opt.textContent='（暂无已保存的有效登录态）';biliAccountSel.append(opt);
  }else{
   for(const a of validAccs){
    const opt=document.createElement('option');opt.value=a.key;opt.textContent=`${a.uname||'B站账号'} (UID ${a.mid||a.key})`;biliAccountSel.append(opt);
   }
   if(prevAcc&&validAccs.some(a=>a.key===prevAcc))biliAccountSel.value=prevAcc;
   else if(cur?.loggedIn)biliAccountSel.value=cur.key;
  }
  if(biliStatus.loggedIn&&!biliStatus.loginInProgress)biliAccountLine.textContent=`已保存登录态：${cur?.uname||'已认证账号'}${cur?.mid?' (UID '+cur.mid+')':''} · 仅在登录失效时弹窗/扫码`;
  else if(biliStatus.loginInProgress)biliAccountLine.textContent=biliStatus.qrAvailable?'请使用手机哔哩哔哩 App 扫描下方二维码完成登录（登录后长期保存至本机 runtime/）：':'正在生成 B 站登录二维码…';
  else biliAccountLine.textContent='登录未就绪或已失效'+(biliStatus.lastError?' · '+biliStatus.lastError:'（点击“生成 B 站登录二维码”完成登录，后续无需重复扫码）');
  biliLoginBtn.textContent=biliStatus.loggedIn?'扫码新增/切换 B 站号':(biliStatus.loginInProgress?'刷新 B 站登录二维码':'生成 B 站登录二维码');
  biliLoginBtn.disabled=biliLoginStarting||biliTask?.state==='running';
  biliLogoutBtn.disabled=biliLoginBtn.disabled||!!biliStatus.loginInProgress;
  biliLogoutBtn.hidden=!biliStatus.loggedIn;
  if(biliStatus.loginInProgress&&biliStatus.qrAvailable){
   const now=Date.now();
   if(biliQr.hidden||now-lastQrAt>15000){biliQr.hidden=false;biliQr.src='/host/publish/bilibili/qr.png?t='+now;lastQrAt=now;}
  }else{biliQr.hidden=true;lastQrAt=0;}
 }
 const selected=exportFolders.find(f=>f.mp4Path===biliFolderSel.value);
 const busy=!biliAccountSel.value||!!biliStatus?.loginInProgress||biliStarting||biliTask?.state==='running'||!selected?.compliant;
 biliDraftBtn.disabled=busy;
 biliSubmitBtn.disabled=busy;
 biliCancelBtn.hidden=biliTask?.state!=='running';
 biliTaskLine.textContent=biliTask?Math.round(biliTask.progress*100)+'% · '+biliTask.message+(biliTask.output?' · '+biliTask.output:''):'';
}
async function refreshBiliStatus(verify=false){
 try{
  const account=!biliStatus?.loginInProgress&&biliAccountSel.value||undefined;
  biliStatus=await callTool<BilibiliStatusResponse>(tools.accountStatus,{verify,account});
  paintBili();
  if(biliStatus.loginInProgress)setTimeout(()=>void refreshBiliStatus(false),1500);
 }catch(e){tell((e as Error).message);}
}
function applyFolderDefaults(folderName:string){
 const item=exportFolders.find(f=>f.mp4Path===folderName);if(!item)return;
 biliTitleIn.value=item.title;
 biliCoverIn.value=item.coverPath?item.title+'.jpg':'';
 biliDescIn.value=item.defaultDescription;
 biliFixedInfo.textContent=item.compliant
  ?`标题锁定：${item.title} ｜ 分类：${item.fixedDeclaration||'无声明'} · ${item.fixedPartition} · ${item.fixedTags.join('/')}`
  :`不合规：${item.issues.join('；')}`;
}
async function refreshExportsList(){
 try{
  exportFolders=(await callTool<ExportFolderSummary[]>(tools.videos,{verbose:true})).filter(f=>f.hasMp4);
  const prev=biliFolderSel.value;
  biliFolderSel.replaceChildren();
  for(const item of exportFolders){
   const opt=document.createElement('option');opt.value=item.mp4Path;
   const mb=item.mp4SizeBytes?(item.mp4SizeBytes/1048576).toFixed(1)+' MB':'MP4';
   const pub=item.published?(item.published.mode==='draft'?' · 已存草稿':' · 已投稿'):'';
   if(item.compliant){
    opt.textContent=`【${item.source}】${item.title} (${mb}${pub})`;
   }else{
    opt.disabled=true;
    opt.textContent=`【${item.source}】${item.title} (${mb})（不合规：${item.issues[0]||'不符合规范'}）`;
   }
   biliFolderSel.append(opt);
  }
  const firstCompliant=exportFolders.find(f=>f.compliant);
  if(prev&&exportFolders.some(f=>f.mp4Path===prev&&f.compliant))biliFolderSel.value=prev;
  else if(firstCompliant){biliFolderSel.value=firstCompliant.mp4Path;applyFolderDefaults(firstCompliant.mp4Path);}
  else{
   biliFolderSel.value='';
   biliTitleIn.value='';
   biliCoverIn.value='';
   biliDescIn.value='';
   biliFixedInfo.textContent=exportFolders.length?'暂无符合统一表单规范的成片。':'暂无成片，请先导出 MP4。';
  }
  paintBili();
 }catch(e){tell((e as Error).message);}
}
biliFolderSel.onchange=()=>applyFolderDefaults(biliFolderSel.value);
biliRefreshFolders.onclick=()=>void refreshExportsList();
biliLoginBtn.onclick=async()=>{if(biliLoginStarting)return;const refresh=Boolean(biliStatus?.loginInProgress);biliLoginStarting=true;lastQrAt=0;biliQr.hidden=true;paintBili();try{biliStatus=(await callTool<{status:BilibiliStatusResponse}>(tools.login,{refresh})).status;paintBili();setTimeout(()=>void refreshBiliStatus(false),1200);}catch(e){tell((e as Error).message);}finally{biliLoginStarting=false;paintBili();}};
biliAccountSel.onchange=()=>void refreshBiliStatus(false);
biliVerifyBtn.onclick=()=>void refreshBiliStatus(true);
biliLogoutBtn.onclick=async()=>{try{biliStatus=await callTool<BilibiliStatusResponse>(tools.logout,{account:biliAccountSel.value||undefined});paintBili();}catch(e){tell((e as Error).message);}};
async function startBiliPublish(isDraft:boolean){
 if(biliStarting||biliTask?.state==='running')return;
 const folder=biliFolderSel.value;if(!folder){tell('请先选择已导出的视频目录');return;}
 const item=exportFolders.find(f=>f.mp4Path===folder);
 if(!item?.compliant){tell('请选择符合统一表单规范的成片');return;}
 if(!isDraft&&!confirm(`确认使用 ${biliAccountSel.selectedOptions[0]?.textContent} 立即公开投稿《${item.title}》到 B 站吗？`))return;
 biliStarting=true;paintBili();
 try{
  const body={
   account:biliAccountSel.value||undefined,
   videoPath:folder,
   description:biliDescIn.value.trim()||undefined,
   isDraft
  };
  biliTask=await callTool<TaskInfo>(tools.publish,{...body,waitSeconds:0});
  clearTimeout(biliTimer);void refreshBiliTask();
 }catch(e){tell((e as Error).message);}finally{biliStarting=false;paintBili();}
}
biliDraftBtn.onclick=()=>void startBiliPublish(true);
biliSubmitBtn.onclick=()=>void startBiliPublish(false);
biliCancelBtn.onclick=async()=>{if(!biliTask)return;try{await callTool(tools.cancel,{taskId:biliTask.id});}catch(e){tell((e as Error).message);}};
async function refreshBiliTask(){try{const tasks=await callTool<TaskInfo[]>(tools.status);if(biliTask)biliTask=tasks.find(t=>t.id===biliTask!.id);else biliTask=tasks.filter(t=>t.kind==='bilibili').at(-1);paintBili();}catch(e){tell((e as Error).message);}finally{if(biliTask?.state==='running')biliTimer=setTimeout(()=>void refreshBiliTask(),1000);}}

 paintBili();
 return ()=>{
  if(biliTask?.state!=='running'){biliTask=undefined;void refreshBiliTask();}
  if(!biliStatus?.loginInProgress)void refreshBiliStatus(false);
  void refreshExportsList();
 };
}
