export const VIDEO_FORM_FILE='video-info.json';
export type VideoKind='history-feature'|'country-intro'|'battle';
export const videoKindLabels:Record<VideoKind,string>={
 'history-feature':'历史正片',
 'country-intro':'国家介绍',
 battle:'对战视频',
};
export const videoKindPrefixes:Record<VideoKind,string>={
 'history-feature':'[正片]',
 'country-intro':'[架空国家]',
 battle:'[架空对战]',
};
const ALL_KIND_PREFIXES=Object.values(videoKindPrefixes);

export interface VideoForm {
 schemaVersion:1;
 kind:VideoKind;
 title:string;
 description:string;
 tags:string[];
 partition:string;
 declaration:string;
}

const TITLE_LIMIT=80;
const DESCRIPTION_CHAR_LIMIT=2000;
const DESCRIPTION_BYTE_LIMIT=5000;
const TAG_COUNT_MIN=1;
const TAG_COUNT_MAX=10;
const TAG_CHAR_LIMIT=20;
const forbidden='\\/:*?"<>|';
const fullwidth='＼／：＊？＂＜＞｜';
const truncateTitle=(title:string,limit:number)=>title.slice(0,limit).replace(/[\uD800-\uDBFF]$/u,'');

export function normalizeVideoTitle(raw:string,fallback='地图推演'){
 const safe=raw.replace(/[\u0000-\u001f\u007f]/g,' ').trim().replace(/^[. ]+|[. ]+$/g,'');
 const mapped=[...safe].map(char=>{
  const index=forbidden.indexOf(char);
  return index>=0?fullwidth[index]:char;
 }).join('');
 const title=truncateTitle(mapped,TITLE_LIMIT).replace(/[. ]+$/g,'');
 if(/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(title))return '视频 '+truncateTitle(title,TITLE_LIMIT-3).trimEnd();
 return title||fallback;
}

export function stripKindPrefix(title:string):string{
 let value=title.trim();
 for(const prefix of ALL_KIND_PREFIXES){
  if(value.startsWith(prefix)){
   value=value.slice(prefix.length).trim();
   break;
  }
 }
 return value;
}

export function withKindPrefix(kind:VideoKind,raw:string,fallback='地图推演'):string{
 const prefix=videoKindPrefixes[kind];
 const stripped=stripKindPrefix(raw);
 const cleanFallback=stripKindPrefix(normalizeVideoTitle(fallback,'地图推演'))||'地图推演';
 const inner=normalizeVideoTitle(stripped,cleanFallback);
 const maxInner=TITLE_LIMIT-prefix.length;
 const truncatedInner=truncateTitle(inner,maxInner).replace(/[. ]+$/g,'')||truncateTitle(cleanFallback,maxInner).trimEnd();
 return prefix+truncatedInner;
}

export function videoMediaNames(title:string){
 return {video:title+'.mp4',cover:title+'.jpg',cover4x3:title+'-4x3.jpg'};
}

function utf8ByteLength(text:string):number{
 return new TextEncoder().encode(text).length;
}

export function validateVideoForm(form:unknown,folderName:string):string[]{
 const issues:string[]=[];
 if(!form||typeof form!=='object'||Array.isArray(form))return ['表单不是有效对象'];
 const f=form as Record<string,unknown>;
 if(f.schemaVersion!==1)issues.push('表单版本号须为 1');
 const kind=typeof f.kind==='string'&&Object.prototype.hasOwnProperty.call(videoKindLabels,f.kind)?f.kind as VideoKind:undefined;
 if(!kind)issues.push('视频类型无效');
 if(typeof f.title!=='string'||!f.title.trim()){
  issues.push('缺少表单标题');
 }else{
  const title=f.title;
  if(title!==folderName)issues.push('表单标题与文件夹名不一致');
  if(title!==normalizeVideoTitle(title))issues.push('标题包含非法字符或不符合规范');
  if(Array.from(title).length>TITLE_LIMIT)issues.push(`标题超过 ${TITLE_LIMIT} 字符`);
  if(kind&&!title.startsWith(videoKindPrefixes[kind]))issues.push(`标题须以 ${videoKindPrefixes[kind]} 开头`);
 }
 if(typeof f.description!=='string'||!f.description.trim()){
  issues.push('缺少视频简介');
 }else{
  const desc=f.description;
  if(Array.from(desc).length>DESCRIPTION_CHAR_LIMIT)issues.push(`简介超过 ${DESCRIPTION_CHAR_LIMIT} 字符`);
  if(utf8ByteLength(desc)>DESCRIPTION_BYTE_LIMIT)issues.push(`简介超过 ${DESCRIPTION_BYTE_LIMIT} 字节`);
  if(/[<>]/.test(desc))issues.push('简介不能包含 < 或 >');
 }
 if(!Array.isArray(f.tags)){
  issues.push('缺少标签数组');
 }else{
  if(f.tags.length<TAG_COUNT_MIN||f.tags.length>TAG_COUNT_MAX)issues.push(`标签数量须为 ${TAG_COUNT_MIN}-${TAG_COUNT_MAX} 个`);
  const seen=new Set<string>();
  for(const tag of f.tags){
   if(typeof tag!=='string'){issues.push('标签须为字符串');continue;}
   const trimmed=tag.trim();
   const len=Array.from(trimmed).length;
   if(len<1||len>TAG_CHAR_LIMIT)issues.push(`标签「${tag}」长度须为 1-${TAG_CHAR_LIMIT} 字符`);
   if(seen.has(trimmed))issues.push(`标签「${trimmed}」重复`);
   seen.add(trimmed);
  }
 }
 if(typeof f.partition!=='string'||!f.partition.trim())issues.push('缺少分区');
 if(typeof f.declaration!=='string')issues.push('声明须为字符串');
 return issues;
}
