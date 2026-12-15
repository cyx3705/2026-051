// MODE-HISTORY-047. Only the copy and artwork belong to the project.
// The panel geometry, font sizes, legend and slot count stay in the renderer.
export type SidebarPeriod={from:string;title:string;text:string};
export const sidebarTextLimit=42;
export function paragraph(text:string){
 return text.split(/[\r\n]+/).map(s=>s.trim()).filter(Boolean)
  .reduce((body,line)=>body+(/[a-z0-9]$/i.test(body)&&/^[a-z0-9]/i.test(line)?' ':'')+line,'');
}
export type SidebarFlag={from:string}&(
 |{kind:'text';title:string;caption:string}
 |{kind:'us';rows:number[];stripes:13|15}
 |{kind:'image';src:string});
export type SidebarEvent={id:string;date:string;title:string;detail:string};
export type HistorySidebar={
 title?:string;label:string;periods:SidebarPeriod[];flags:SidebarFlag[];events?:SidebarEvent[];
};

const validDay=(s:string)=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&
 Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const fits=(s:string,max:number)=>typeof s==='string'&&!!s.trim()&&!/[\r\n]/.test(s)&&[...s].length<=max;
function dates(list:{from:string}[],name:string){
 if(!Array.isArray(list)||!list.length||list.some((p,i)=>!validDay(p?.from)||i>0&&p.from<=list[i-1].from))
  throw Error(name+'需要有效且严格递增的生效日期');
}
export function validateSidebar(data:HistorySidebar){
 if(!fits(data?.label,10)||data.title!==undefined&&!fits(data.title,12))throw Error('片名最多 12 字，栏目名最多 10 字');
 dates(data.periods,'简介');dates(data.flags,'旗帜');
 const periods=data.periods.map(p=>{
  // Accept earlier three-field JSON and local drafts, then save one paragraph.
  const {from,title,lines}=p as SidebarPeriod&{lines?:string[]};
  const legacy=Array.isArray(lines)&&lines.every(line=>typeof line==='string')?lines.join(''):'';
  const text=paragraph(typeof p.text==='string'?p.text:legacy);
  if(!fits(title,10)||!fits(text,sidebarTextLimit))
   throw Error(from+' 简介标题限 10 字，正文限 '+sidebarTextLimit+' 字，均不能为空');
  return {from,title,text};
 });
 let bytes=0;
 for(const f of data.flags){
  if(f.kind==='text'&&fits(f.title,5)&&fits(f.caption,10))continue;
  if(f.kind==='us'&&[13,15].includes(f.stripes)&&Array.isArray(f.rows)&&f.rows.length<=10&&
   f.rows.every(n=>Number.isInteger(n)&&n>=1&&n<=12))continue;
  if(f.kind==='image'&&typeof f.src==='string'&&/^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(f.src)){
   bytes+=f.src.length;
   if(bytes>3*1024*1024)throw Error('旗帜图片总量过大，请缩小图片');
   continue;
  }
  throw Error(f.from+' 旗帜格式无效');
 }
 if(data.events!==undefined&&!Array.isArray(data.events))throw Error('事件文案格式无效');
 const ids=new Set<string>();
 for(const e of data.events??[]){
  if(!validDay(e?.date)||!fits(e.id,200)||ids.has(e.id)||!fits(e.title,18)||!fits(e.detail,96))
   throw Error('事件需有唯一编号和有效日期，标题最多 18 字，正文最多 96 字');
  ids.add(e.id);
 }
 return {...data,periods};
}

export function sidebarAt(data:HistorySidebar,date:string){
 function current<T extends {from:string}>(list:T[]){
  for(let i=list.length-1;i>=0;i--)if(list[i].from<=date)return list[i];
 }
 return {period:current(data.periods),flag:current(data.flags)};
}
