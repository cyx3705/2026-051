import {chapters,layerNames,markerSeconds,type FilmMarkers,type FilmMarker,type CountryProfile} from './photo-video.js';

export const rounds=['complete',...chapters] as const;
export type Round=typeof rounds[number];
export type Flag=string|{stripes:string[];vertical?:boolean};
export interface FilmScript {
 nativeName?:string;
 flag?:Flag;
 markers?:Partial<FilmMarkers>;
 lines:Partial<Record<Round,string[]>>;
}
// The reference frames keep the surrounding countries and their labels visible.
export const roundHelp:Record<Round,string>={
 complete:'第一句用“某国是一个地处……的国家”或“某国位于……”点明地区。再用一处海湾、河谷、山口或邻国勾出疆域特征，说明它如何影响当地生活。国名已在卡头，避免重复长全称。另填 nativeName 和 flag，真实国旗用 ISO 两字母代码，自拟旗用横纹或竖纹色值。',
 terrain:'沿一条能在图上找到的路线讲地势起伏。从哪片平原进入哪道山脉？挑一处坡地、盆地或隘口，说明它把哪些地方隔开或连在一起，怎样影响聚居或往来。平坦小岛可以讲岸线与聚落。最高峰要核对新国界。',
 water:'追踪一条有名字的河从哪里来，经过哪座城，在哪里汇流、出境或入海。选其中一段讲渡口、灌溉、航运或洪水怎样改变生活。跨境河段要分清内外。少河的岛屿可讲海峡、港湾和淡水来源，不能从蓝线断定通航。',
 landscape:'把镜头落到一处具体地方，写出从山坡到谷底或从海岸到内陆能看到的变化。让植被、田地或牧场和当地人的一种劳作、饮食或建筑习惯发生联系。景观颜色不能证明树种、民族或气候。',
 economy:'先交代现代经济规模，再从经济场选一个有地名的集聚区，讲清当地生产什么、在哪里加工或交易、怎样运出去。选最有依据的环节。数字和产业都要能追溯，不能看色猜产值。缺可靠总量时以具体产业联系为主。',
 cities:'用首都和另一座城市的分工串起一段历史。沿河港、山口、铁路等说明为什么在这里建城，今天居民靠什么生活。只够一座城时写城内新旧职能。地图大字和旧首都符号不能决定新首都。',
 divisions:'交代一级区划。挑一个具体行政区及其治所，讲一处山界、流域、岛链或历史传统如何影响治理。有完整依据才写总数，别把底图省界直接当作现行政区。'
};
const fictionalHelp:Record<Round,string>={
 complete:'按用户设定确定本地国名和旗色，没有设定时从地域语言、历史文化或共同生计中取材。选一条贯穿全片的地方特色，后面用不同细节展开。',
 terrain:'可以把山口写成聚落往来或地方习俗传播的路径，避免凭山势杜撰一场战役。',
 water:'选择本国沿岸的一座城或一个港湾，写河海怎样把不同地区的人联系起来。不要照搬原国家的水资源结论。',
 landscape:'用一种本地特有的生活场景表现文化。把推演的风俗记在底稿里，勿把邻国习俗笼统套给全民。',
 economy:'按最终辖区核算，不能照抄原国家总量。若有 economyShares，每项 share 是该来源国留在本国的经济权重比例，包含整国和已扣除划出部分的净份额。只乘一次，不再重复加减。',
 cities:'尊重指定首都。未指定时从境内真实聚落里选址，用交通、历史或区域平衡解释。若无城市依据，写聚落格局，不凭空搬来境外名城。',
 divisions:'沿用用户命名和层级。没有设定时可依本国城镇、山河和旧地名拟定一套一致的区划，点出为何这样划分，不照搬原国制度。'
};
export function writingContext(edited:boolean){
 const voice=edited
  ?'以本国出品的地理纪录片口吻，用第三人称介绍这个国家。优先遵守 setting 和已定国名、首都、历史、文化。空白处依据真实山河、城市和地方传统合理推演。把推演与史实分开记在 notes，成片直接叙述本国生活，不提创作过程，也不在每段重复国名。'
  :'用第三人称介绍现实国家。只写可核实的地理、历史、文化和制度，勿虚构。';
 return voice+'地图以 2000 年为底，统计另注明年份。按最终疆界看图，境外仍有地名。cityLabels 是境内标注样本（经纬度为度），不代表完整名单、首都或人口排名。每轮读图并对照 script.lines 和 notes，保持地名译法和设定一致。修订时核对受影响的后文。用一个具体地方讲清一件事和它的影响。删掉换个国名也成立的句子，例如“资源丰富、区位优越”。每行不超过 17 字，按语意断行。整段正文须达到 minChars，标点计入，空白不计。行数上限见 maxLines。';
}
export function writingHelp(key:Round,edited:boolean){
 const parts=[`本轮正文合计至少 ${minChars(key)} 字，标点计入，空白不计。最多 ${lineLimit(key)} 行，每行最多 17 个字符。`,roundHelp[key]];
 if(key!=='complete')parts.push(`结合本轮参考图和正文，按讲解顺序在 markers 填至少两个不同地点。每项含简短标注 name、经度 lon 和纬度 lat（度），可参考 cityLabels，也可选山口、河湾等。镜头逐点拉近，每处停留 ${markerSeconds} 秒。`);
 if(edited)parts.push(fictionalHelp[key]);
 if(key==='economy'){
  parts.push('查现代权威统计，统一年份、币种和价格口径。');
  if(edited)parts.push('优先使用辖区匹配的统计。整区加减，重叠去重。缺分区 GDP 时，逐项计算来源国 GDP × 经济场积分占比，再求和。人均用新总量除以同期总人口，增速按可比两期重算。');
 }
 if(key==='cities'||key==='economy'){
  parts.push('人口按同年人口统计或人口栅格另算，不套经济权重。城市人口须分清市域和都会区。只在最后取整。注明年份，推算值写“约”，在 notes 留来源、原值、比例和算式。资料不足就省略数字。');
 }
 return parts.join('');
}
export function authorNote(value:unknown){
 if(value===undefined)return;
 if(typeof value!=='string'||!value.trim()||Array.from(value).length>4000)throw Error('设定或底稿须为 1 至 4000 字');
 return value.trim();
}
export const roundLabel=(stage:Round)=>stage==='complete'?'国家简介':layerNames[stage];
export const minChars=(stage:Round)=>stage==='complete'?50:100;
export const lineLimit=(stage:Round)=>stage==='complete'?4:8;
const charCount=(lines:string[])=>Array.from(lines.join('').replace(/[\s\u200b]/gu,'')).length;
// Existing drafts may contain captions saved before the minimums were introduced.
export const nextRound=(draft:FilmScript)=>rounds.find(key=>charCount(draft.lines[key]??[])<minChars(key)||
 (key!=='complete'&&(draft.markers?.[key]?.length??0)<2));
export function roundKey(value:unknown):Round{
 if(!rounds.includes(value as Round))throw Error('请使用返回的 stage');
 return value as Round;
}
function checkText(value:unknown,max:number,label='每行'){
 if(typeof value!=='string'||!value.trim()||Array.from(value.trim()).length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error(label+'须为 1 至 '+max+' 个可见字符');
 return value.trim();
}
function parseMarkers(input:unknown):FilmMarker[]{
 if(!Array.isArray(input)||input.length<2)throw Error('本层至少需要两个不同位置的标注 markers');
 const seen=new Set<string>();
 return input.map((item,i)=>{
  const {name,lon,lat}=item??{};
  if(!Number.isFinite(lon)||Math.abs(lon)>180||!Number.isFinite(lat)||Math.abs(lat)>85.051129)
   throw Error('请核对第 '+(i+1)+' 个标注的经纬度（度）');
  const key=[lon===180?-180:lon,lat].join(',');
  if(seen.has(key))throw Error('同层标注位置不能重复');
  seen.add(key);
  return {name:checkText(name,16,'标注名称'),lon,lat};
 });
}
export function fillRound(script:FilmScript,args:Record<string,unknown>):FilmScript{
 const key=roundKey(args.stage);
 if(!script.lines[key]&&key!==nextRound(script))throw Error('请先填写 '+nextRound(script));
 const input=args.lines===undefined&&args.markers!==undefined?script.lines[key]:args.lines;
 if(!Array.isArray(input)||!input.length||input.length>lineLimit(key))throw Error('本轮请填写 1 至 '+lineLimit(key)+' 行');
 const lines=input.map(line=>checkText(line,17));
 const count=charCount(lines),minimum=minChars(key);
 if(count<minimum)throw Error(`${roundLabel(key)}正文至少 ${minimum} 字，当前 ${count} 字，还差 ${minimum-count} 字。标点计入，空白不计。`);
 const next={...script,lines:{...script.lines,[key]:lines}};
 if(key!=='complete'){
  const points=parseMarkers(args.markers===undefined?script.markers?.[key]:args.markers);
  next.markers={...script.markers,[key]:points};
 }else{
  if(args.markers!==undefined)throw Error('国家简介无需标注，请为六个讲解图层选点');
  next.nativeName=checkText(args.nativeName??script.nativeName,48);
  const flag=(args.flag??script.flag) as Flag;
  if(typeof flag==='string'&&/^[a-z]{2}$/i.test(flag))next.flag=flag.toLowerCase();
  else if(flag&&typeof flag==='object'&&Array.isArray(flag.stripes)&&flag.stripes.length>0&&flag.stripes.length<=8&&
   flag.stripes.every(s=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s))&&(flag.vertical===undefined||typeof flag.vertical==='boolean')){
   next.flag={stripes:flag.stripes,vertical:flag.vertical===true};
  }else throw Error('flag 需为两字母国旗代码，或含 1 至 8 个 #RRGGBB 色值的 stripes 对象');
 }
 return next;
}
export function makeProfile(name:string,script:FilmScript,flagImage?:string):CountryProfile{
 if(nextRound(script)||!script.flag||!script.nativeName)throw Error('还需填写 '+nextRound(script));
 const {complete,...chapters}=script.lines;
 const flag=typeof script.flag==='string'?{stripes:[],flagImage}:script.flag;
 return {name,markers:script.markers as FilmMarkers,nativeName:script.nativeName,...flag,introduction:complete!,chapters:chapters as CountryProfile['chapters']};
}

export const filmTool={
 name:'nomos_country_video',
 description:'生成国家地图视频。简介常驻，六个讲解图层各填至少两个 markers，视频随点数延长。可单独 fill 指定轮的 markers 修改选点。start 传 country 三字码或拍照页 selection，架空国家 start 用 setting 保留用户设定。按返回的 session 用 status 取图。遵照 context 和 help 看一张图再 fill 一段，notes 保存设定与数据依据，七轮后用 nomos_music 试听，select_music 选 clipId，export 后轮询 status。read 可回看，fill 可修订。',
 inputSchema:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{enum:['start','status','read','fill','select_music','export','cancel']},
  country:{type:'string',description:'拍照基准地图三字代码，例如 DEU'},
  selection:{type:'string',description:'拍照页交给 AI 的选区编号，包含改界和自建国家'},
  setting:{type:'string',maxLength:4000,description:'start 时传用户已给的历史、文化、首都和制度等设定，七轮共用'},
  notes:{type:'string',maxLength:4000,description:'fill 时记本轮资料来源、统计计算和推演设定，仅供后续写作与核对，不上屏'},
  session:{type:'string'},stage:{enum:rounds},lines:{type:'array',description:`国家简介至少 ${minChars('complete')} 字，最多 ${lineLimit('complete')} 行。其余每段至少 ${minChars('terrain')} 字，最多 ${lineLimit('terrain')} 行。标点计入，空白不计。`,items:{type:'string',maxLength:17},maxItems:lineLimit('terrain'),minItems:1},
  markers:{type:'array',minItems:2,description:'六个讲解图层按顺序选点。可单独重填本层完整标注列表，保留正文和底稿。',items:{
   type:'object',additionalProperties:false,required:['name','lon','lat'],properties:{
    name:{type:'string',minLength:1,maxLength:16},lon:{type:'number',minimum:-180,maximum:180},lat:{type:'number',minimum:-85.051129,maximum:85.051129}
   }}},
  nativeName:{type:'string',maxLength:48},flag:{oneOf:[{type:'string',pattern:'^[a-zA-Z]{2}$'},
   {type:'object',properties:{stripes:{type:'array',items:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}},vertical:{type:'boolean'}},required:['stripes']}]},
  clipId:{type:'string'},displayQuality:{type:'number'}
 }}
};
