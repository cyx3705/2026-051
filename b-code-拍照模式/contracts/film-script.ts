import {sources,type Diplomacy} from '../../b-code-共享组件/media/contracts/diplomacy.js';
import {chapters,layerNames,markerSeconds,type FilmMarkers,type FilmMarker,type FilmRiver,type EthnicChart,type CountryProfile,type CityStats} from './photo-video.js';

export const rounds=['complete',...chapters] as const;
export type Round=typeof rounds[number];
export type Flag=string|{stripes:string[];vertical?:boolean};
export interface FilmScript {
 diplomacy?:Diplomacy;
 ethnicity?:EthnicChart;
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
 complete:'左上角常驻简介概括国家形成与版图演变，交代立国由来、政体气质与今日核心格局。每次可按该国特点与设定自由调整切入角度和写法（不拘泥固定编年公式），聚焦一两条真正定义该国的主线，不要在简介框里硬塞一串杂乱的时间节点；现实国家边界长期稳定时讲清其沿革，不硬编变动，避免罗列年代、地理位置和邻国。定稿后仍可随时单独 fill 修改 complete 重写简介，不影响九层正文、标注与旗帜。另填 nativeName 和 flag，真实国旗用 ISO 两字母代码，低地联邦用 lowlands-lion 金狮双波旗，波旁联合王国用 bourbon 白底金百合旗，其他自拟旗用横纹或竖纹色值。',
 terrain:'先说哪类地形面积占比最高、约占多少。只用 terrainShares（按最终疆界从高度场估算，percent 已是百分数，按面积降序），显示并列就说并列，缺数据时只讲地势。饼图自动绘制，正文无需罗列四项。再沿地图讲清最大平原的名称与位置、最高峰的名称与海拔（米），以及一处有名字的特色地貌（如盆地）和它的成因或影响。按正文顺序优先标注这些地点。按最终国界核对地名、排名和峰高，在 notes 记录依据。只有确属本国独有才能称“特有”。没有平原或山峰时改讲主要地形或最高点，无法核实排名时不要写“最大”“最高”。',
 water:'点名国内著名河流和流经本国的世界名河，讲清流向、沿岸城市或汇流地点。指出境内多年平均流量最大的河流，讲清有“母亲河”之称的河流及文化或历史缘由；现实国家无公认称谓时不硬套。正文对比全国多雨、少雨地区，分别给出同一气候期的代表性年降水量（毫米）。标注与讲解对应的河段。无常年河流时讲季节性水系或淡水来源。缺依据就省略相应断言。',
 landscape:'开头交代主要气候带（如热带、亚热带、温带、寒带），跨带时简述地域差异。再讲一两种主要景观及分布。面积比例只用 landscapeShares（2024 年卫星分类估算，按面积降序，percent 已是百分数），用“约”，无需罗列整个饼图。没有数据就省略比例。选一处具名特色景观，讲清它有何不同。结合当地自然保护区或国家公园说明保护对象，再介绍有代表性的世界自然遗产、世界文化遗产或自然与文化双遗产。优先标注上述地点。按最终疆界查证气候带、保护地名称和范围，按联合国教科文组织名录核实遗产类别，跨境项目只讲境内部分，依据记入 notes。缺少相应项目时改讲可核实的当地景观，不得编造名录身份或凭图色推断气候。',
 population:'先点名人口最多的一级行政区，交代估算年份和约有多少人。对照人口密度图，选两三个省、州或大区，讲清人口集中在哪里、哪里相对稀疏，以及河谷、交通或特色产业怎样影响聚落。标注两处能看出差异的具体地点，避免重复区划轮。',
 diplomacy:'写清外国如何看待本国。正文先讲国际评价、哪些地区的观感有差异及原因，再按有年份和范围的居民调查讲本国对外来者的接纳或排斥、跨国交流与国际化程度。区分政府立场、外国公众与本国受访者，不能把政策、护照或外来人口占比当作全民态度。事件从 neighbors 中挑至少两个邻国，在邻国境内标注地点，标题点名该国，小字用具体交往或争议解释其看法。仅一个邻国时选该国两个地方。没有邻国才改用境内两处外交地点。',
 ethnicity:'写清主体民族或人数相近的主要民族、聚居地区和单一、二元或多样的构成。结合具体制度、交往或合作讲民族团结，查证主要民族矛盾、诉求和分离主义运动的时间、地区、参与者及现状。区分地方自治与独立诉求、历史冲突与当前形势，不能用多样性推断冲突，不能把组织立场归给整个民族。资料不足不下“无分离主义”或问题多寡的断言。至少两处标注用具体地点讲清共同生活或分歧。',
 economy:'先点名经济场积分最高、最低的一级行政区，再讲人均经济场积分最高的地区。区分总量与人均，不能把积分说成 GDP 或收入。查证经济质量突出的省份，明确比较指标和年份。结合两三个省份的代表产业，讲清当地产品、技术升级或产业转型，标注对应的生产基地或港口。',
 cities:'先介绍首都的位置、历史和今天的职能，即使首都未进前八也要讲。区分首都与最大城区。再选两三座著名城市，沿河港、山口或铁路讲清建城缘由，以及当地产业、文化地标或居民生活。标注首都与代表城市，按讲解顺序选点。只有一座城时讲城内不同地点。地图大字和旧首都符号不能决定新首都。',
 divisions:'正文先点名面积最大的一级行政区，说明方位和范围。用当地的省、州、大区等称谓。再挑两三个有代表性的一级行政区，分别讲清特色产业、具体产品及一处当地独特的自然或人文特点，说明两者的联系。'
};
const fictionalHelp:Record<Round,string>={
 complete:'以用户的 setting 和最终疆界为准，每次可按设定自由调整简介切入角度与写法——用凝练的片头导语讲清真正定义该国的立国主线、政体气质与疆域格局（如王室统绪、宪章联合或霸业兴衰），避免在简介框里堆砌一串碎年代和流水账式时间节点。保留指定的建国背景、本地国名与旗色，未设定部分结合地缘格局严谨自洽地补全，在 notes 区分史实、设定和推演，绝不照搬原国家建国史。',
 terrain:'改界后按最终疆界重核最大平原与最高峰归属，不照搬原国排名。左下角正文用 1 句锚定主体地形或最高峰数据后，主体改为讲山河的军事与边疆史——点明最高峰与核心平原在何年因何场战役、条约或勘界归入本国，历代在此修筑过何种关隘、炮台、矿区或以平原为大后方决战。地图事件标注标题按“年代/战事/史称+地标”拟定，detail 写出夺取或勘界年份、守御史实及其对今日国界或地名的影响，赋予地标扎实的架空历史故事。',
 water:'按最终疆界重新分段、合计河长并判定跨境属性，不照搬原国排名，按改界后地域核对降水分布。左下角正文简明交代流量与多雨/少雨降水锚点后，主体写大河的兴衰史——明确将境内一条核心大河定义为本国的“母亲河”，写出它在何代定都、开凿漕运、筑坝分洪、水战抵御或条约划界中的历史地位。地图事件标题点出河段与历史称号，detail 写入该河段关联的建闸年代、渡河战役、界河和约或水旱治理史实。',
 landscape:'改界后重核气候带和保护地范围，严禁将原国的现实名录头衔转给架空国家。左下角正文简要交代气候带与景观占比后，主体转向生态与遗迹背后的人类史——讲清森林、草原或海岸曾如何因海军造林、军马牧场、战火荒废或圣地巡礼而变迁，并交代政权在何年通过何种诏令/法案封护为皇家猎苑、国家公园或战功纪念林。地图事件标题突出历史身份，detail 写出封护或建园年代、历史典故及其留存至今的文化仪式或遗风。',
 divisions:'改界后的统计按最终辖境内的原一级区划分片积分，只计留在境内的部分。沿用用户设定，说明与旧地名的对应关系，不得照搬原国家整省面积和排名。左下角正文以最大省区与特色产业作简明锚点后，重点展开省制与地方史渊源——写明现行区划源自何时何代的行省改制、军区改土、总督辖区并入或王室特许状，以及地方传统如何塑造今日产业。区划事件标注按历史档案笔法写出各省围绕自治权、税赋、语言或主权归属的百年风波与结局。',
 population:'按最终辖境分片汇总，只算留在境内的人口，沿用设定和区划轮地名，不照搬原国家整省人口和排名。左下角正文以人口最多省区与密度色阶作简短锚点后，全部聚焦人口聚散的架空迁移史——点明特定年代的改界移民、王朝迁都、大运河/干线铁路通车、战后屯垦实边或军工基地迁建如何造就今日稠密走廊与稀疏边地。地图事件标题点出聚落与历史浪潮，detail 写出当地人口聚散的年代、政策或战事动因及留存至今的城市/边地肌理。',
 ethnicity:'架空国家由 AI 根据 setting、最终疆界、地方历史和人口分布填写 ethnicity.basis=fiction 及 groups 百分比，合计 100，设定与推演记入 notes，勿冒充现实普查。可引用与设定吻合的区域或自行选点。左下角正文与事件标注围绕多民族共处的历史契约与磨合史展开——交代何年颁布的多语王室宪章、地方议席配额、宗派宽容令或某次族群起义、自治和谈与跨界迁徙，写出年份、地点及对今日政局的余韵。',
 economy:'按最终辖区核算。economyShares 的 share 为对应来源地划入或保留的净份额，已经扣除划出部分。左下角正文保持 GDP 与积分口径准确，以数字作简明锚点后，主体写百年工商业与贸易演进史——讲述昔日王室兵工厂、特许贸易公司、统一度量衡与关税同盟或自由港条约，如何在特定历史节点转化为今日的工业走廊与国际枢纽港。地图事件标题突出历史枢纽身份，detail 写出基地或港口兴起与转型的具体年代、契机与今日产业格局。',
 cities:'尊重指定首都，未指定时从境内真实聚落里选址，用交通、历史或区域平衡解释，若无城市依据则写聚落格局，不凭空搬来境外名城。左下角正文按城市史脉络展开——先交代首都建国史（何年经何战役或条约定鼎或扩建、为何不迁他处），再选两三座历史名城讲清其昔日作为陪都行宫、海军军港、和约签署地或铁路要冲的兴起史与今日市民生活。地图事件标题用“历史角色+城名”，detail 写出每座城在架空史上的转折年份、关键史事与保留至今的地标职能。',
 diplomacy:'架空国家按 setting 和各地民众感受由 AI 推演，basis=fiction。综合共同历史、贸易、文化和摩擦，记录推演理由，不冒充民调。为全体邻国及全球最友好、最不友好各四国给出分值。左下角正文与邻国标注 detail 用国际关系史笔法交代根源——写出历史上曾共同缔结的同盟条约、王室联姻、领土瓜分、海峡争夺战或长期关税博弈，让邻国好恶与本国民众心态立足于真实的架空历史恩怨之上。'
};
export function writingContext(edited:boolean,parent?:string){
 const voice=edited
  ?'面向历史爱好者，以架空历史地理纪录片旁白口吻、第三人称介绍这个国家。优先遵守 setting 和已定国名、首都、历史、文化；每轮保持面积、高程、河长、人口、GDP 等统计口径绝对准确，但绝不写成枯燥地理教材或统计年鉴。左下角正文采取“以史带地”写法：数据仅用 1 至 2 行精准作锚，其余篇幅全部写成历史脉络——写出具体纪年、王朝/政体转折、战役和约、筑城治水、迁徙改制等因果演变；每个图层只留能凸显历史厚重感的事实，把设定依据与推演脉络记在 notes，成片直接叙述，不提创作过程，也不每段重复国名。'
  :parent?`本片介绍单独取景的地区，所属国代码为 ${parent}。“国家”指本选区，讲清地区沿革与归属，按实际情况介绍行政中心。勿虚构建国、首都或独立地位，旗帜优先用经核实的地方旗，缺失时用所属国旗。只统计区内数据。`
  :'用第三人称介绍现实国家。只写可核实的地理、历史、文化和制度，勿虚构。';
 return voice+'地图以 2000 年为底，统计另注明年份。按最终疆界看图，境外仍有地名。cityLabels 是境内标注样本（经纬度为度），不代表完整名单、首都或人口排名。每轮读图并对照 script.lines 和 notes，保持地名译法和设定一致。修订时核对受影响的后文。九个图层的讲解用具体地方讲清事件和影响。删掉换个国名也成立的句子，例如“资源丰富、区位优越”。直接用自然语言撰写完整段落（可传整段文字或分段数组），画面将按栏宽与中文标点自动换行，无需手动按固定行宽断行。整段正文须在 minChars 至 maxChars 字之间（标点计入，空白不计）。';
}
const titleMin=4,titleMax=18,detailMin=10,detailLimit=120;
export const divisionMarkerTopic=(edited:boolean)=>edited?'省份分离主义相关事件':'省份介绍';
function divisionMarkerHelp(edited:boolean){
 const topic=divisionMarkerTopic(edited);
 const scope='标注优先选两个不同的一级行政区，按当地称谓命名，坐标落在对应辖区内的具体地点。';
 return scope+(edited
  ?`架空国家的每个标注都讲${topic}。结合 setting、最终疆界和已写历史大胆推演：标题按“省名+历史事变/年份”拟定，小字以历史档案体写清何年何派系因何主张分离、曾爆发何种抗税、兵变或独立风波、最终遭平定还是借自治宪章留邦；若设定倾向统一，也可写当地因特定条约利益而维持统一的关键历史博弈及今日影响。在 notes 区分既定设定和推演。`
  :`现实国家的每个标注都做${topic}。标题点出省名和代表特色，小字用省会、地貌、物产、产业或历史文化解释该省的独特之处。联网核实省名、地点和事实，在 notes 留资料出处。没有省级划分时按当地实际区划选两个代表地点，不虚构省份或政治情节。`);
}
export function writingHelp(key:Round,edited:boolean,usa=false){
 const parts=[`本轮正文合计 ${minChars(key)} 至 ${maxChars(key)} 字（标点计入，空白不计）；可直接传整段文字（或分段数组），画面将按栏宽与中文标点自动换行，无需一行一行手动折行。`,roundHelp[key]];
 if(key!=='complete'){
  const subject=key==='divisions'?'，detail 补充本轮指定的省份事件与来龙去脉':edited?'的历史冠名地点（推荐“年代/史称/历史角色 + 地标”），detail 按历史档案三要素展开：1) 具体纪年与条约/战事/敕令，2) 转折博弈过程，3) 留存至今的格局或地名印记':'的地名或地标，detail 用一句话点明这里与本层有关的特征、成因或作用';
  parts.push(`结合本轮参考图和正文，按讲解顺序在 markers 填至少两个不同地点。每项含标题 name、小字解释 detail、经度 lon 和纬度 lat（度），可参考 cityLabels，也可选山口、河湾等。标题用 ${titleMin} 至 ${titleMax} 字${subject}，避免重复标题。小字解释至少 ${detailMin} 字，最多 ${detailLimit} 字（支持卡片自动换行）。标题和解释均计标点、忽略空白，不计入正文。每个标注共 ${markerSeconds} 秒，标注先显示，0.25 秒后镜头移向目标。目标可以位于初始画面外。总时长包含移动、阅读和淡出。`);
 }
 if(edited)parts.push(fictionalHelp[key]);
 if(key==='terrain')parts.push('大字卡自动显示 nationalArea 的领土面积 areaKm2（平方公里）、世界排名 rank 和面积最接近的现实国家 comparison。按最终选区与同版地图样本估算，正文不必复述。不要当成官方面积排名，不加回分出的海外领土。收到 areaWarning 时省略面积和排名。');
 if(key==='complete'&&!edited)parts.push('联网核实关键年代、事件和疆界沿革，在 notes 留下出处链接。对照参考图，若 2000 年底图与现状有别，明确区分时间和范围。争议地区区分实际管辖与主张，不凭图色断定归属。');
 if(key==='ethnicity'&&usa&&!edited){
  parts[1]='根据美国人口普查局 2020 普查小区分布图写种族和族裔构成。officialSupplement.scope 是本片实际范围，美国本土仅含相连48州及华盛顿特区，不能称全美。西语裔或拉丁裔单列，其余七类均为非西语裔。图色仅表示小区人数最多的类别，不一定过半，不能当作民族聚居边界。联网核查两个具体地点及历史背景，勿从分布推断冲突。notes 引用官方原文和口径。地图和饼图按小区自动生成，省略 ethnicity。';
 }else if(key==='ethnicity'){
  parts.push('提交 ethnicity 对象。groups 按人口降序，最多八项，尾部合并为其他。为各主要民族填写中文短名 name、境内代表点 lon/lat。用 regionIds 匹配 ethnicAreas 中核实的聚居区。ethnicContext 提供补充地名和代表点，核实后可采用原名与坐标。地图沿用独立民族场配色，按 GeoEPR 区域、HEG 欧洲分布、GeoEPR 全国分布顺序补缺。全国分布不表示当地多数。不可按面积算人口，不把宗教当民族。无匹配时仅标代表点。');
  if(!edited)parts.push('现实国家必须联网查证。优先核读 UNdata POP 26 表 ethnicTable，核对年份、选区、互斥分类及脚注。若可用，basis=un，按 ethnicTable.groups 原顺序给中文名和位置，不传 percent。不得将国籍、语言、宗教、出生地或多选结果当作民族。表缺失、范围不符或口径不可用必须查联合国承认的该国政府官方普查或统计机构补齐，basis=government，提供官方原文链接 source、年份 year、补缺原因 reason、各组 percent 合计 100。仅经官方证实不细分民族才用 basis=undivided，同样给出处、年份与原因，省略 groups，显示全国人口未细分，不能推断其为单一民族。如有 officialSupplement，核实后可沿用其 basis，按表中原顺序填写名称和位置即可，来源和人数自动读取，不传 percent。不得编造比例。notes 必须写明口径、年份、聚居依据与民族关系的可核实资料链接，改稿一并更新。');
 }
 if(key==='diplomacy'){
  parts.push('填 diplomacy 和 notes。ratings 使用 ISO 三字码及统一的 -100 至 100 分，正数友好，负数不友好，0 为有据的中性。方向是各国对本国。全球样本两端各取最多四国，邻国另按 neighbors 上色。地图蓝色本国、灰色未评级，只有陆邻及 300 公里内隔海相望者参与地图染色。参考图先标出周边，提交后按分值着色。可用邻国的 lon、lat 作标注，核实具体地点。');
  if(!edited)parts.push('现实国家必须联网核实。优先政府权威数据 government，其次权威跨国调查 survey，再查第三国资料 thirdCountry，优先美国、中国。尽量覆盖全球与所有邻国。输同一时期、同一问题、同口径的所有可比国家，填 year、metric、source。优先净好感度（好感率减反感率，百分点），不得把未表态当反对。notes 留出处、样本范围、原指标和换算，另列本国居民态度及国际化资料链接和年份。无证据就明说资料不足，缺测不赋分。无可比数据用 unavailable、空 ratings，说明检索情况。不得把有限样本称作世界排名，不能混用政府和民调分数，不能主观编造现实分数。');
 }
 if(key==='population'){
  parts.push('全国大字卡自动展示 nationalPopulation 的全国总人口 population、人口世界排名 rank、人口密度 density（人/平方公里）和密度世界排名 densityRank，并对比总人口最接近的现实国家 comparison。按同年人口密度场与最终选区面积估算，不必复述图表。不得把前八人口之和当作全国总数。收到 populationWarning 时省略全国指标和名次。');
  parts.push('用 divisionStats.top 的人口前八，top[0] 人口最多，population 单位人，GHS-POP 估算年份见 year。地图由浅黄到深红表示人口密度升高，采用对数色标。图表按总人数排序，人口最多不等于密度最高。不能凭颜色读出人数或断言无人居住。地名和成因核实后记入 notes。收到 divisionWarning 时省略缺失的省级名次和数值。');
 }
 if(key==='divisions'){
  parts.push(divisionMarkerHelp(edited));
  parts.push('只用 divisionStats.areaTop 的境内面积前八，areaTop[0] 即 largest，areaKm2 单位平方公里，按网格估算，数字取整并用“约”。不重复念榜，不把入榜数当总数。核实行政层级、产业和地名，依据留在 notes。收到 divisionWarning 时省略排名和数值。');
 }
 if(key==='water'){
  parts.push('查水文、气象和统计机构资料。用境内测站的多年平均流量比较，不能用河长、洪峰或境外入海流量代替。在 notes 留下测站、降水统计期及文化称谓依据。');
  parts.push('rivers、境内河长前八、国际属性 international 和最高可用境内年均流量已由 NomosData 自动按最终选区生成，不必手填。先阅读 MCP 返回的 rivers、maxFlow、riverSource 和 riverWarning；河段 km 是境内长度估算，沿国界河段计一次，流量仅在存在可用 HydroRIVERS reach 时显示且注明模型估算。正文应仍核查世界名河、母亲河、多雨与少雨区年降水量（毫米）及测站依据。不得把空数组当成境内无河。架空或改界国家只使用最终选区重新计算结果，不套用原国家排名。仅当核实到更可靠来源时，才在 fill 中同时传入更正后的 rivers 和 riverSource；保留其他自动值。');
 }
 if(key==='economy'){
  parts.push('全国大字卡自动读取 nationalGdp，显示 2025 年名义 GDP、按最终人口密度场积分相除的人均 GDP、两项世界估算排名和总量最接近的现实国家 comparison。只按返回的同年现价美元和样本解释，不另编数字，不必在正文重复。若收到 gdpWarning，遵照提示补录并留来源。');
  parts.push('读取 divisionStats.economy。top 按经济强度乘球面格面积累加，percent 是占全国积分的百分数，前八自动绘图。全体一级行政区中，top[0] 最高、weakest 最低，highestPerCapita 是按人口密度场人数折算的人均最高区，perCapitaIndex 以全国人均为 100。不得拿第八名代替末位。极小辖区、稀疏人口会放大人均值，注明是模型估算。并列要说明，只有一区不做省际比较。收到 regionalEconomyWarning 时省略省级积分和省级名次。');
  parts.push('写稿时主动联网核实经济质量和特色产业。优先查统计部门、区域创新报告等覆盖各省的同年可比资料，结合研发强度、劳动生产率、产业结构等证据。若有权威质量评价，点明排第一的省及依据。只有单项排名时明确说哪项领先，证据不足不称质量全国第一。不能按经济场、人均名次或地图颜色推断经济质量。在 notes 留出处链接、年份、指标、产业发展依据。');
  if(edited)parts.push('系统逐项计算来源国 GDP × 经济场积分占比，再求和。不要再次加减，标明估算。');
 }
 if(key==='cities'){
  parts.push('读取 cityStats.top：按最终疆界内 2025 年满五万人的连续城区统计，当 cityStats.metric 为 gdp 时按各格 2025 年人口乘原属国人均 GDP 累加估算城市 GDP（gdpUsd，单位美元，仅估算规模对比，不直接套用省榜经济场格值），否则按连续城区人口排序，取前八。相连城区跨行政区合并，联名只算一项。国内前三项 worldRank 是各自的连续城区同口径世界估算排名，worldCount 是全球样本数，大字卡自动展示。不足三座按实显示，不得补位或手填名次。点出首善或首位城市，不逐条念榜，不用 cityLabels 排名。不得写成行政市或都会区统计。收到 cityWarning 时只引用仍有数据的榜项，缺少 worldRank 时不报世界名次。');
  parts.push('联网核实真实首都、著名城市、译名与地标，多首都要讲清分工。核对每行 lon、lat，遇到外文、歧义或未命名城区时查证后按榜单顺序用 cityNames 补齐整组中文短名，保持连片关系及名次，无法确定时不猜。在 notes 留下依据与链接。');
  parts.push('涉及具体城市人口时须按同年人口统计或人口栅格另算，分清市域、连续城区和都会区，只在最后取整；注明年份，推算值写“约”，在 notes 留来源、原值、比例和算式，资料不足就省略数字。');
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
export const maxChars=(stage:Round)=>stage==='complete'?90:200;
export const lineLimit=(stage:Round)=>stage==='complete'?5:12;
const charCount=(lines:string[])=>Array.from(lines.join('').replace(/[\s\u200b]/gu,'')).length;
function validTitle(name:unknown):name is string{
 return typeof name==='string'&&charCount([name])>=titleMin&&charCount([name])<=titleMax&&
  /[\p{L}\p{N}]/u.test(name)&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name);
}
function validDetail(detail:unknown,name:string):detail is string{
 return typeof detail==='string'&&charCount([detail])>=detailMin&&charCount([detail])<=detailLimit&&
  /[\p{L}\p{N}]/u.test(detail)&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(detail)&&detail.trim()!==name;
}
// Earlier drafts may have enough captions and pins but still lack explanations.
export const nextRound=(draft:FilmScript)=>rounds.find(key=>{
 if(charCount(draft.lines[key]??[])<minChars(key))return true;
 if(key==='complete')return false;
 if(key==='ethnicity'&&!draft.ethnicity)return true;
 if(key==='diplomacy'&&!draft.diplomacy)return true;
 if(key==='water'&&(!Array.isArray(draft.rivers)||!draft.riverSource?.trim()))return true;
 const points=draft.markers?.[key];
 return !points||points.length<2||points.some(p=>!validTitle(p?.name)||!validDetail(p.detail,p.name));
});
export function roundKey(value:unknown):Round{
 if(!rounds.includes(value as Round))throw Error('请使用返回的 stage');
 return value as Round;
}
function checkText(value:unknown,max:number,label='每行'){
 if(typeof value!=='string'||!value.trim()||Array.from(value.trim()).length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error(label+'须为 1 至 '+max+' 个可见字符');
 return value.trim();
}
export function renameCities(stats:CityStats|undefined,input:unknown):CityStats{
 if(!stats||!Array.isArray(input)||input.length!==stats.top.length)throw Error('cityNames 必须按城市榜原顺序提供相同数量的名称');
 const top=stats.top.map((city,i)=>({...city,name:checkText(input[i],16,'城区名称')}));
 if(new Set(top.map(city=>city.name)).size!==top.length)throw Error('同名城区请加地区名区分');
 return {...stats,top};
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
  if(!validTitle(name))throw Error(`第 ${i+1} 个标注标题 name 须为 ${titleMin} 至 ${titleMax} 字，标点计入，空白不计`);
  const title=name.trim();
  if(!validDetail(detail,title))throw Error(`第 ${i+1} 个标注请用 detail 填写解释文字，须为 ${detailMin} 至 ${detailLimit} 字，标点计入，空白不计`);
  return {name:title,detail:detail.trim(),lon,lat};
 });
}
function normalizeLines(input:unknown,key:Round):string[]{
 const maximum=maxChars(key),maxSegs=lineLimit(key),maxLen=maximum+60;
 if(typeof input==='string'){
  if(/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(input))throw Error('正文不能包含控制字符');
  const lines=input.split(/\r?\n+/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length||lines.length>maxSegs)throw Error('本轮正文请填写 1 至 '+maxSegs+' 段');
  return lines.map(line=>checkText(line,maxLen,'每段'));
 }
 if(!Array.isArray(input)||!input.length||input.length>maxSegs)throw Error('本轮正文请填写 1 至 '+maxSegs+' 段（或直接传整段文字）');
 return input.map(line=>checkText(line,maxLen,'每段'));
}
export function fillRound(script:FilmScript,args:Record<string,unknown>):FilmScript{
 const key=roundKey(args.stage);
 if(!script.lines[key]&&key!==nextRound(script))throw Error('请先填写 '+nextRound(script));
 if(args.diplomacy!==undefined&&key!=='diplomacy')throw Error('外交数据仅用于外交轮');
 if(args.ethnicity!==undefined&&key!=='ethnicity')throw Error('民族数据仅用于民族轮');
 const riverEdit=args.rivers!==undefined||args.riverSource!==undefined;
 if(riverEdit&&key!=='water')throw Error('河长排名仅用于水文轮');
 if(args.gdpUsd!==undefined&&key!=='economy')throw Error('GDP 仅用于经济轮');
 if(args.cityNames!==undefined&&key!=='cities')throw Error('城市榜名称仅用于城市轮');
 const input=args.lines===undefined&&(args.markers!==undefined||args.diplomacy!==undefined||args.ethnicity!==undefined||riverEdit||args.gdpUsd!==undefined||args.cityNames!==undefined)?script.lines[key]:args.lines;
 const lines=normalizeLines(input,key);
 const count=charCount(lines),minimum=minChars(key),maximum=maxChars(key);
 if(count<minimum)throw Error(`${roundLabel(key)}正文至少 ${minimum} 字，当前 ${count} 字，还差 ${minimum-count} 字。标点计入，空白不计。`);
 if(count>maximum)throw Error(`${roundLabel(key)}正文最多 ${maximum} 字，当前 ${count} 字，超出 ${count-maximum} 字。标点计入，空白不计。`);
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
  if(args.markers!==undefined)throw Error('国家简介无需标注，请为九个讲解图层选点');
  next.nativeName=checkText(args.nativeName??script.nativeName,48);
  const flag=(args.flag??script.flag) as Flag;
  if(typeof flag==='string'&&(flag==='lowlands-lion'||flag==='bourbon'||/^[a-z]{2}$/i.test(flag)))next.flag=flag.toLowerCase();
  else if(flag&&typeof flag==='object'&&Array.isArray(flag.stripes)&&flag.stripes.length>0&&flag.stripes.length<=8&&
   flag.stripes.every(s=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s))&&(flag.vertical===undefined||typeof flag.vertical==='boolean')){
   next.flag={stripes:flag.stripes,vertical:flag.vertical===true};
  }else throw Error('flag 需为两字母国旗代码、lowlands-lion、bourbon，或含 1 至 8 个 #RRGGBB 色值的 stripes 对象');
 }
 return next;
}
export function makeProfile(name:string,script:FilmScript,flagImage?:string):CountryProfile{
 if(nextRound(script)||!script.flag||!script.nativeName)throw Error('还需填写 '+nextRound(script));
 const {complete,...chapters}=script.lines;
 const flag=typeof script.flag==='string'?{stripes:[],flagImage}:script.flag;
 return {name,diplomacy:script.diplomacy,ethnicity:script.ethnicity,markers:script.markers as FilmMarkers,rivers:script.rivers!,nativeName:script.nativeName,...flag,introduction:complete!,chapters:chapters as CountryProfile['chapters']};
}

export const filmTool={
 name:'nomos_country_video',
 description:'生成国家地图视频。左上角常驻简介讲述国家形成与版图演变，随后依次讲解地形、水文、景观、区划、人口、民族、经济、城市和外交。地形轮 nationalArea 自动展示最终疆界面积和世界估算排名。外交轮传 diplomacy、标注和 notes，全球友好与不友好各四国，地图只染邻国，现实按政府、权威调查、第三国资料顺序核实。民族轮按 ethnicTable、ethnicAreas 填 ethnicity，美国普查小区自动出图并省略 ethnicity，其他现实国家先查联合国，缺项以政府官方资料补齐，架空由 AI 设定。各层至少两个 markers，视频随点数延长。区划轮展示一级行政区面积前八 divisionStats.areaTop，标注按 markerTopic 分流，架空国家讲省份分离主义相关事件，现实国家做省份介绍。人口轮展示 nationalPopulation 的全国总人口、人口密度和两项世界排名，以及人口密度图和一级行政区人口前八 divisionStats.top，均按最终选区积分。经济轮 nationalGdp 大字展示名义 GDP、人均 GDP、两项世界估算排名和现实对标国，按 divisionStats.economy 展示省级经济场积分占比前八，查证经济质量及各省产业。城市轮按 cityStats.top 展示 2025 年连续城区估算 GDP 前八（缺少人均基准时回退人口）和前三座的 worldRank 世界排名，介绍首都与著名城市。水文河长和最高可用境内流量由本地 NomosData 按最终选区自动估算，可通过 rivers 与 riverSource 手动更正。数据不可用时返回 cityWarning、divisionWarning、regionalEconomyWarning 或 riverWarning。可单独 fill 指定轮的 markers 修改选点。start 传 country 三字码或拍照页 selection，架空国家 start 用 setting 保留用户设定，已定首都时另传 capital 经纬度。按返回的 session 用 status 取图。遵照 context 和 help 看一张图再 fill 一段，notes 保存设定与数据依据，十轮后用 nomos_music 试听，select_music 选 clipId，export 自动生成 16:9 和 4:3 封面，轮询 status 获取成片及封面路径 coverPath、coverPath4x3。read 可回看，fill 可修订。',
 inputSchema:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{enum:['start','status','read','fill','select_music','export','cancel']},
  country:{type:'string',description:'拍照基准地图三字代码，例如 DEU'},
  selection:{type:'string',description:'拍照页交给 AI 的选区编号，包含改界和自建国家'},
  diplomacy:{type:'object',additionalProperties:false,required:['basis','metric','ratings'],properties:{
   basis:{enum:sources},metric:{type:'string',minLength:1,maxLength:16},year:{type:'integer',minimum:1900},
   source:{type:'string',maxLength:1200},ratings:{type:'array',items:{type:'object',additionalProperties:false,
    required:['iso','score'],properties:{iso:{type:'string'},score:{type:'number',minimum:-100,maximum:100}}}}
  }},
  ethnicity:{type:'object',additionalProperties:false,required:['basis'],properties:{
   basis:{enum:['un','government','undivided','fiction']},
   source:{type:'string',maxLength:1200,description:'官方统计或不细分民族的官方依据链接'},
   reason:{type:'string',maxLength:500,description:'联合国数据不适用、缺项或官方不细分的原因'},
   year:{type:'integer',minimum:1900},groups:{type:'array',maxItems:8,items:{
    type:'object',additionalProperties:false,required:['name'],properties:{
     name:{type:'string',minLength:1,maxLength:14},percent:{type:'number',exclusiveMinimum:0,maximum:100},
     lon:{type:'number',minimum:-180,maximum:180},lat:{type:'number',minimum:-85,maximum:85},
     regionIds:{type:'array',items:{type:'integer'},uniqueItems:true}
    }}}
  }},
  gdpUsd:{type:'number',exclusiveMinimum:0,description:'仅在经济轮 gdpWarning 要求补录时，填最终选区 2025 年名义 GDP，单位美元。notes 须含年份、依据链接与算式。人均、排名和对标国均自动计算。'},
  cityNames:{type:'array',minItems:1,maxItems:8,items:{type:'string',minLength:1,maxLength:16},description:'仅城市轮。按 cityStats.top 原顺序提供已核实的全部城区短名，只改显示名，不改人口、估算 GDP、位置、国内排序或世界名次。'},
  capital:{type:'object',description:'start 时如设定指定了首都，传该城中心经纬度，匹配境内最近的城市（15 公里内）',required:['lon','lat'],additionalProperties:false,
   properties:{lon:{type:'number',minimum:-180,maximum:180},lat:{type:'number',minimum:-85,maximum:85}}},
  setting:{type:'string',maxLength:4000,description:'start 时传用户已给的历史、文化、首都和制度等设定，十轮共用'},
  notes:{type:'string',maxLength:4000,description:'fill 时记本轮资料来源、统计计算和推演设定，仅供后续写作与核对，不上屏'},
  session:{type:'string'},stage:{enum:rounds},lines:{
   description:`国家简介写国家形成与版图演变，合计 ${minChars('complete')} 至 ${maxChars('complete')} 字；其余每段 ${minChars('terrain')} 至 ${maxChars('terrain')} 字（标点计入，空白不计）。可直接传整段文字（或分段数组），画面按栏宽自动换行。`,
   oneOf:[
    {type:'string',minLength:1,maxLength:300},
    {type:'array',items:{type:'string',minLength:1,maxLength:300},minItems:1,maxItems:lineLimit('terrain')}
   ]
  },
  rivers:{type:'array',description:'可选的人工核实/更正项。默认从 NomosData 自动估算，不必手填。手动传入须与 riverSource 一起提交；最长八条，按境内河长排序。',items:{
  type:'object',additionalProperties:false,required:['name','km','international'],properties:{
    name:{type:'string',minLength:1,maxLength:10},km:{type:'number',exclusiveMinimum:0,description:'境内河段总长度，单位公里'},
    riverId:{type:'string',maxLength:120,description:'自动结果的稳定数据实体标识，手动更正时可保留'},
    international:{type:'boolean',description:'干流跨国或为界河填 true，完全在境内填 false'}
   }}},
  riverSource:{type:'string',minLength:1,maxLength:1200,description:'手动更正 rivers 时必填，记来源与计算口径；不上屏。'},
  omitFlow:{type:'boolean',description:'水文轮查证模型流量与河流错配时可隐藏该估值，须同时在 notes 说明依据。传 false 恢复显示。'},
  markers:{type:'array',minItems:2,description:`九个讲解图层按顺序选点。区划轮按 markerTopic 和 help 撰写事件。每个标注含运镜共 ${markerSeconds} 秒。可单独重填本层完整标注列表，保留正文和底稿。`,items:{
   type:'object',additionalProperties:false,required:['name','detail','lon','lat'],properties:{
    detail:{type:'string',minLength:detailMin,maxLength:detailLimit,description:'标题下的解释文字（支持自动换行），说明该地点与本层主题相关的特征、历史事件、成因或作用。'},
    name:{type:'string',minLength:titleMin,maxLength:titleMax},lon:{type:'number',minimum:-180,maximum:180},lat:{type:'number',minimum:-85.051129,maximum:85.051129}
   }}},
  nativeName:{type:'string',maxLength:48},flag:{oneOf:[{const:'lowlands-lion'},{const:'bourbon'},{type:'string',pattern:'^[a-zA-Z]{2}$'},
   {type:'object',properties:{stripes:{type:'array',items:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}},vertical:{type:'boolean'}},required:['stripes']}]},
  clipId:{type:'string'},displayQuality:{type:'number'}
 }}
};
