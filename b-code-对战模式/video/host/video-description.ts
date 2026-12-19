import type {BattleScript} from '../contracts/battle-script.js';
import {stripKindPrefix,withKindPrefix,type VideoForm} from '../../../b-code-共享组件/media/contracts/video-form.js';

export function buildDefaults(script:BattleScript|null,title:string,_descriptionMode:'minimal'|'timeline'|'custom'='timeline'):VideoForm{
 const isShowcase=script?.meta.scenario==='showcase';
 const names=script?.meta.names;
 const fps=script?.meta.fps??60;
 const fullTitle=withKindPrefix('battle',title);
 const displayTitle=stripKindPrefix(fullTitle);
 const lines:string[]=[
  isShowcase
   ?`【${displayTitle}】使用 Nomos 二维连续场地图引擎渲染导出 2K ${fps}fps 中国标准地图展示视频。`
   :`【${displayTitle}】使用 Nomos 二维连续场地图引擎实时推演并导出 2K ${fps}fps 视频。`
 ];
 if(!isShowcase&&names?.length===2)lines.push(`交战双方：${names[0]}（红方） vs ${names[1]}（蓝方）`);
 if(script?.meta.duration)lines.push(`${isShowcase?'视频时长':'推演时长'}：${Math.round(script.meta.duration)} 秒（含 3D 球面全景开场转场）`);
 lines.push(
  isShowcase
   ?'中国地图数据来源合规性过审：依据中国官方标准行政区划与国界向量构建，完整呈现藏南、阿克赛钦、南海十段线与诸岛、台湾省及钓鱼岛等领土与海疆边界。'
   :'地理底图与边界依据 Natural Earth / Mapzen / Sentinel-2 / Copernicus GHSL 等公开数据，纯架空历史地图推演，仅供娱乐。'
 );
 return{
  schemaVersion:1,
  kind:'battle',
  title:fullTitle,
  declaration:isShowcase?'':'含虚构演绎内容',
  partition:isShowcase?'知识':'游戏',
  tags:isShowcase?['中国地图','地图','中国标准地图','合规过审','GIS','Nomos']:['Nomos','架空世界观','架空历史','地图推演','战线模拟','策略游戏','娱乐'],
  description:lines.join('\n').slice(0,2000)
 };
}

