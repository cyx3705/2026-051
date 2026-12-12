import {layerNames,type CountryProfile} from './photo-video.js';

export const rounds=['complete','terrain','water','landscape','economy','cities','divisions'] as const;
export type Round=typeof rounds[number];
export type Flag=string|{stripes:string[];vertical?:boolean};
export interface FilmScript {
 nativeName?:string;
 flag?:Flag;
 lines:Partial<Record<Round,string[]>>;
}
export const roundHelp:Record<Round,string>={
 complete:'根据完整成图概括国名、位置与邻国。另填 nativeName 和 flag。真实国旗用 ISO 两字母代码，架空旗用横纹或竖纹色值。',
 terrain:'结合地形图介绍主要平原、山脉、山峰与特殊地貌。',
 water:'结合水文图说明重要河流、流向、运河和水资源条件。',
 landscape:'介绍植被、景观与自然风貌区。',
 economy:'经济场仅示意空间分布。介绍发达区和相对落后地区，GDP、增速或人均数据须核实并注明年份，不可从颜色推算。',
 cities:'介绍首都及主要城市的区位和职能。',
 divisions:'简述一级行政区与特色区划。不要把原有省界直接当成新设行政区。',
};
export const roundLabel=(stage:Round)=>stage==='complete'?'国家简介':layerNames[stage];
export const lineLimit=(stage:Round)=>stage==='complete'?2:stage==='divisions'?3:6;
export const nextRound=(draft:FilmScript)=>rounds.find(key=>!draft.lines[key]);
export function roundKey(value:unknown):Round{
 if(!rounds.includes(value as Round))throw Error('请使用返回的 stage');
 return value as Round;
}
function checkText(value:unknown,max:number){
 if(typeof value!=='string'||!value.trim()||Array.from(value.trim()).length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error('每行须为 1 至 '+max+' 个可见字符');
 return value.trim();
}
export function fillRound(script:FilmScript,args:Record<string,unknown>):FilmScript{
 const key=roundKey(args.stage);
 if(!script.lines[key]&&key!==nextRound(script))throw Error('请先填写 '+nextRound(script));
 if(!Array.isArray(args.lines)||!args.lines.length||args.lines.length>lineLimit(key))throw Error('本轮请填写 1 至 '+lineLimit(key)+' 行');
 const lines=args.lines.map(line=>checkText(line,17));
 const next={...script,lines:{...script.lines,[key]:lines}};
 if(key==='complete'){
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
 return {name,nativeName:script.nativeName,...flag,introduction:complete!,chapters:chapters as CountryProfile['chapters']};
}

export const filmTool={
 name:'nomos_country_video',
 description:'生成60秒国家地图视频。start 传 country 三字码或拍照页 selection，按返回的 session 用 status 取图。看一张图再 fill 一段，七轮后用 nomos_music 试听，select_music 选 clipId，export 后轮询 status。read 可回看，fill 可修订。',
 inputSchema:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{enum:['start','status','read','fill','select_music','export','cancel']},
  country:{type:'string',description:'拍照基准地图三字代码，例如 DEU'},
  selection:{type:'string',description:'拍照页交给 AI 的选区编号，包含改界和自建国家'},
  session:{type:'string'},stage:{enum:rounds},lines:{type:'array',items:{type:'string',maxLength:17},maxItems:6,minItems:1},
  nativeName:{type:'string',maxLength:48},flag:{oneOf:[{type:'string',pattern:'^[a-zA-Z]{2}$'},
   {type:'object',properties:{stripes:{type:'array',items:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}},vertical:{type:'boolean'}},required:['stripes']}]},
  clipId:{type:'string'},displayQuality:{type:'number'}
 }}
};
