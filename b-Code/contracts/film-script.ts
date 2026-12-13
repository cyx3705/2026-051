import {chapters,layerNames,markerSeconds,type FilmMarkers,type FilmMarker,type FilmRiver,type CountryProfile} from './photo-video.js';

export const rounds=['complete',...chapters] as const;
export type Round=typeof rounds[number];
export type Flag=string|{stripes:string[];vertical?:boolean};
export interface FilmScript {
 nativeName?:string;
 flag?:Flag;
 rivers?:FilmRiver[];
 riverSource?:string;
 riverEstimated?:boolean;
 markers?:Partial<FilmMarkers>;
 lines:Partial<Record<Round,string[]>>;
}
// The reference frames keep the surrounding countries and their labels visible.
export const roundHelp:Record<Round,string>={
 complete:'第一句用“某国是一个地处……的国家”或“某国位于……”点明地区。再用一处海湾、河谷、山口或邻国勾出疆域特征，说明它如何影响当地生活。国名已在卡头，避免重复长全称。另填 nativeName 和 flag，真实国旗用 ISO 两字母代码，自拟旗用横纹或竖纹色值。',
 terrain:'先说哪类地形面积占比最高、约占多少。只用 terrainShares（按最终疆界从高度场估算，percent 已是百分数，按面积降序），显示并列就说并列，缺数据时只讲地势。饼图自动绘制，正文无需罗列四项。再沿地图讲清最大平原的名称与位置、最高峰的名称与海拔（米），以及一处有名字的特色地貌（如盆地）和它的成因或影响。按正文顺序优先标注这些地点。按最终国界查证地名、排名和峰高，在 notes 记录依据。只有确属本国独有才能称“特有”。没有平原或山峰时改讲主要地形或最高点，无法核实排名时不要写“最大”“最高”。',
 water:'点名国内著名河流和流经本国的世界名河，讲清流向、沿岸城市或汇流地点。指出境内多年平均流量最大的河流，核实有“母亲河”之称的河流及文化缘由。尊重当地称呼，无公认称谓时不要硬套。正文对比全国多雨、少雨地区，分别给出同一气候期的代表性年降水量（毫米）。标注与讲解对应的河段。无常年河流时讲季节性水系或淡水来源。缺依据就省略相应断言。',
 landscape:'开头交代主要气候带（如热带、亚热带、温带、寒带），跨带时简述地域差异。再讲一两种主要景观及分布。面积比例只用 landscapeShares（2024 年卫星分类估算，按面积降序，percent 已是百分数），用“约”，无需罗列整个饼图。没有数据就省略比例。选一处具名特色景观，讲清它有何不同。结合当地自然保护区或国家公园说明保护对象，再介绍有代表性的世界自然遗产、世界文化遗产或自然与文化双遗产。优先标注上述地点。按最终疆界查证气候带、保护地名称和范围，按联合国教科文组织名录核实遗产类别，跨境项目只讲境内部分，依据记入 notes。缺少相应项目时改讲可核实的当地景观，不得编造名录身份或凭图色推断气候。',
 economy:'先交代现代经济规模，再从经济场选一个有地名的集聚区，讲清当地生产什么、在哪里加工或交易、怎样运出去。选最有依据的环节。数字和产业都要能追溯，不能看色猜产值。缺可靠总量时以具体产业联系为主。',
 cities:'用首都和另一座城市的分工串起一段历史。沿河港、山口、铁路等说明为什么在这里建城，今天居民靠什么生活。只够一座城时写城内新旧职能。地图大字和旧首都符号不能决定新首都。',
 divisions:'交代一级区划。挑一个具体行政区及其治所，讲一处山界、流域、岛链或历史传统如何影响治理。有完整依据才写总数，别把底图省界直接当作现行政区。'
};
const fictionalHelp:Record<Round,string>={
 complete:'按用户设定确定本地国名和旗色，没有设定时从地域语言、历史文化或共同生计中取材。选一条贯穿全片的地方特色，后面用不同细节展开。',
 terrain:'改界后重新核对平原范围和峰顶归属，不能照搬原国家排名。可以讲真实地貌如何影响本国聚落或往来。',
 water:'按最终疆界重新分段、合计河长并判断跨境属性。不能照搬原国排名或“母亲河”称谓，按改界后的地域核对降水分布。',
 landscape:'改界后重新核对气候带和保护地范围。可以讲真实遗产地的景观及当地生活，不能将原国的列名身份直接转给架空国家。',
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
const detailLimit=22;
export function writingHelp(key:Round,edited:boolean){
 const parts=[`本轮正文合计至少 ${minChars(key)} 字，标点计入，空白不计。最多 ${lineLimit(key)} 行，每行最多 17 个字符。`,roundHelp[key]];
 if(key!=='complete')parts.push(`结合本轮参考图和正文，按讲解顺序在 markers 填至少两个不同地点。每项含标题 name、小字解释 detail、经度 lon 和纬度 lat（度），可参考 cityLabels，也可选山口、河湾等。标题用地名，detail 用一句话点明这里与本层有关的特征、成因或作用，避免重复标题。建议 8 至 18 字，最多 ${detailLimit} 字，不计入正文。镜头逐点拉近，每处停留 ${markerSeconds} 秒。`);
 if(edited)parts.push(fictionalHelp[key]);
 if(key==='water'){
  parts.push('查水文、气象和统计机构资料。用境内测站的多年平均流量比较，不能用河长、洪峰或境外入海流量代替。在 notes 留下测站、降水统计期及文化称谓依据。');
  parts.push('rivers、境内河长前八、国际属性 international 和最高可用境内年均流量已由 NomosData 自动按最终选区生成，不必手填。先阅读 MCP 返回的 rivers、maxFlow、riverSource 和 riverWarning；河段 km 是境内长度估算，沿国界河段计一次，流量仅在存在可用 HydroRIVERS reach 时显示且注明模型估算。正文应仍核查世界名河、母亲河、多雨与少雨区年降水量（毫米）及测站依据。不得把空数组当成境内无河。架空或改界国家只使用最终选区重新计算结果，不套用原国家排名。仅当核实到更可靠来源时，才在 fill 中同时传入更正后的 rivers 和 riverSource；保留其他自动值。');
 }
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
function validDetail(detail:unknown,name:string):detail is string{
 return typeof detail==='string'&&Array.from(detail.trim()).length<=detailLimit&&
  /[\p{L}\p{N}]/u.test(detail)&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(detail)&&detail.trim()!==name;
}
// Earlier drafts may have enough captions and pins but still lack explanations.
export const nextRound=(draft:FilmScript)=>rounds.find(key=>{
 if(charCount(draft.lines[key]??[])<minChars(key))return true;
 if(key==='complete')return false;
 if(key==='water'&&(!Array.isArray(draft.rivers)||!draft.riverSource?.trim()))return true;
 const points=draft.markers?.[key];
 return !points||points.length<2||points.some(p=>!validDetail(p.detail,p.name));
});
export function roundKey(value:unknown):Round{
 if(!rounds.includes(value as Round))throw Error('请使用返回的 stage');
 return value as Round;
}
function checkText(value:unknown,max:number,label='每行'){
 if(typeof value!=='string'||!value.trim()||Array.from(value.trim()).length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error(label+'须为 1 至 '+max+' 个可见字符');
 return value.trim();
}
function rankRivers(input:unknown):FilmRiver[]{
 if(!Array.isArray(input))throw Error('水文轮请填写 rivers，按境内长度列出最长的八条河流');
 const seen=new Set<string>();
 const rivers=input.map((item,i)=>{
  const {km,international}=item??{};
  const name=checkText(item?.name,10,'河流短名');
  const id=name.normalize('NFKC').replace(/[\s\u200b]/gu,'').toLowerCase();
  if(!/[\p{L}]/u.test(id)||seen.has(id))throw Error('河流名称无效或重复，请合并同一河流的境内河段');
  seen.add(id);
  if(!Number.isFinite(km)||km<=0)throw Error(`第 ${i+1} 条河的境内长度 km 须为正数`);
  if(typeof international!=='boolean')throw Error(name+' 请用 international 指明是否跨境或为界河');
  const riverId=item?.riverId;
  if(riverId!==undefined&&(typeof riverId!=='string'||riverId.length>120||!/^[\p{L}\p{N}._:-]+$/u.test(riverId)))throw Error(name+' riverId 无效');
  return {name,km,international,...(riverId?{riverId}:{})};
 });
 return rivers.sort((a,b)=>b.km-a.km).slice(0,8);
}
function parseMarkers(input:unknown):FilmMarker[]{
 if(!Array.isArray(input)||input.length<2)throw Error('本层至少需要两个不同位置的标注 markers');
 const seen=new Set<string>();
 return input.map((item,i)=>{
  const {name,detail,lon,lat}=item??{};
  if(!Number.isFinite(lon)||Math.abs(lon)>180||!Number.isFinite(lat)||Math.abs(lat)>85.051129)
   throw Error('请核对第 '+(i+1)+' 个标注的经纬度（度）');
  const key=[lon===180?-180:lon,lat].join(',');
  if(seen.has(key))throw Error('同层标注位置不能重复');
  seen.add(key);
  const title=checkText(name,16,'标注名称');
  if(!validDetail(detail,title))throw Error(`第 ${i+1} 个标注请用 detail 填写一行小字解释，最多 ${detailLimit} 字，不能重复标题`);
  return {name:title,detail:detail.trim(),lon,lat};
 });
}
export function fillRound(script:FilmScript,args:Record<string,unknown>):FilmScript{
 const key=roundKey(args.stage);
 if(!script.lines[key]&&key!==nextRound(script))throw Error('请先填写 '+nextRound(script));
 const riverEdit=args.rivers!==undefined||args.riverSource!==undefined;
 if(riverEdit&&key!=='water')throw Error('河长排名仅用于水文轮');
 const input=args.lines===undefined&&(args.markers!==undefined||riverEdit)?script.lines[key]:args.lines;
 if(!Array.isArray(input)||!input.length||input.length>lineLimit(key))throw Error('本轮请填写 1 至 '+lineLimit(key)+' 行');
 const lines=input.map(line=>checkText(line,17));
 const count=charCount(lines),minimum=minChars(key);
 if(count<minimum)throw Error(`${roundLabel(key)}正文至少 ${minimum} 字，当前 ${count} 字，还差 ${minimum-count} 字。标点计入，空白不计。`);
 const next={...script,lines:{...script.lines,[key]:lines}};
 if(key!=='complete'){
  const points=parseMarkers(args.markers===undefined?script.markers?.[key]:args.markers);
  next.markers={...script.markers,[key]:points};
  if(key==='water'&&riverEdit){
   if(args.rivers===undefined||args.riverSource===undefined)throw Error('人工更正河长时须同时提交 rivers 与 riverSource');
   if(args.rivers!==undefined)next.rivers=rankRivers(args.rivers);
   const source=args.riverSource;
   if(typeof source==='string'&&source.trim()){
    if(Array.from(source.trim()).length>1200)throw Error('河长依据 riverSource 最多 1200 字');
    next.riverSource=source.trim();
   }else if(args.rivers!==undefined)throw Error('手动更正 rivers 时请同时填写 riverSource');
   next.riverEstimated=false;
  }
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
 return {name,markers:script.markers as FilmMarkers,rivers:script.rivers!,nativeName:script.nativeName,...flag,introduction:complete!,chapters:chapters as CountryProfile['chapters']};
}

export const filmTool={
 name:'nomos_country_video',
 description:'生成国家地图视频。简介常驻，六个讲解图层各填至少两个 markers，视频随点数延长。水文河长和最高可用境内流量由本地 NomosData 按最终选区自动估算；可通过 rivers 与 riverSource 手动更正。数据不可用时返回 riverWarning。可单独 fill 指定轮的 markers 修改选点。start 传 country 三字码或拍照页 selection，架空国家 start 用 setting 保留用户设定。按返回的 session 用 status 取图。遵照 context 和 help 看一张图再 fill 一段，notes 保存设定与数据依据，七轮后用 nomos_music 试听，select_music 选 clipId，export 后轮询 status。read 可回看，fill 可修订。',
 inputSchema:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{enum:['start','status','read','fill','select_music','export','cancel']},
  country:{type:'string',description:'拍照基准地图三字代码，例如 DEU'},
  selection:{type:'string',description:'拍照页交给 AI 的选区编号，包含改界和自建国家'},
  setting:{type:'string',maxLength:4000,description:'start 时传用户已给的历史、文化、首都和制度等设定，七轮共用'},
  notes:{type:'string',maxLength:4000,description:'fill 时记本轮资料来源、统计计算和推演设定，仅供后续写作与核对，不上屏'},
  session:{type:'string'},stage:{enum:rounds},lines:{type:'array',description:`国家简介至少 ${minChars('complete')} 字，最多 ${lineLimit('complete')} 行。其余每段至少 ${minChars('terrain')} 字，最多 ${lineLimit('terrain')} 行。标点计入，空白不计。`,items:{type:'string',maxLength:17},maxItems:lineLimit('terrain'),minItems:1},
  rivers:{type:'array',description:'可选的人工核实/更正项。默认从 NomosData 自动估算，不必手填。手动传入须与 riverSource 一起提交；最长八条，按境内河长排序。',items:{
  type:'object',additionalProperties:false,required:['name','km','international'],properties:{
    name:{type:'string',minLength:1,maxLength:10},km:{type:'number',exclusiveMinimum:0,description:'境内河段总长度，单位公里'},
    riverId:{type:'string',maxLength:120,description:'自动结果的稳定数据实体标识，手动更正时可保留'},
    international:{type:'boolean',description:'干流跨国或为界河填 true，完全在境内填 false'}
   }}},
  riverSource:{type:'string',minLength:1,maxLength:1200,description:'手动更正 rivers 时必填，记来源与计算口径；不上屏。'},
  markers:{type:'array',minItems:2,description:'六个讲解图层按顺序选点。可单独重填本层完整标注列表，保留正文和底稿。',items:{
   type:'object',additionalProperties:false,required:['name','detail','lon','lat'],properties:{
    detail:{type:'string',minLength:1,maxLength:detailLimit,description:'标题下的一行小字，说明该地点与本层主题相关的特征、成因或作用。'},
    name:{type:'string',minLength:1,maxLength:16},lon:{type:'number',minimum:-180,maximum:180},lat:{type:'number',minimum:-85.051129,maximum:85.051129}
   }}},
  nativeName:{type:'string',maxLength:48},flag:{oneOf:[{type:'string',pattern:'^[a-zA-Z]{2}$'},
   {type:'object',properties:{stripes:{type:'array',items:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}},vertical:{type:'boolean'}},required:['stripes']}]},
  clipId:{type:'string'},displayQuality:{type:'number'}
 }}
};
