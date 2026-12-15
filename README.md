# NomosStudio

> Nomos 生态的历史地图视频项目工作流、120m 地形超分服务与全境制图小工具集。

项目编号：`2026-051`。继承模板：`0000-001-AIReady`。

本项目从 `2026-047-Nomos` 拆分独立而来，专注于两件事：
1. **历史地图视频**：历史项目校验、时间轴/月度事件回放、`120m` 地形超分推理与训练，以及正片项目（如 `z-正片/1-美国西进/`）。
2. **制图小工具**：全境单帧海报渲染（`Render-Map.ts`）与拍照模式的国家展示视频。

在 Core 的 `b-code-宿主/runtime/modes.json` 的 `modes` 数组加入 `../../../2026-051-NomosStudio/b-Code/modes/historical-map` 与 `../../../2026-051-NomosStudio/b-Code/modes/country-photo`。构建 Studio，启动 8051，再启动 Core 或刷新现有页面。底图默认使用 `http://127.0.0.1:8047`，可用 `NOMOS_RENDER_URL` 指定。数据通过 `NOMOS_DATA_DIR` 或同级 `../2026-050-NomosData/b-Data` 只读加载。

打开 [美国西进](http://127.0.0.1:8047/?mode=historical-map&history=westward-expansion) 或 [拍照模式](http://127.0.0.1:8047/?mode=country-photo)。视频导出需要 Playwright 的 Chromium 和 PATH 中的 FFmpeg，输出至 `b-Code/exports`。

「拍照模式」沿用地图当前的历史日期或 2000 年基准。左键选定或在右下角新建出图国家，选择并入方式后右键并入省、县或整国。右下角可查看出图日期、选择图片尺寸并下载最高 7372 × 8192 的 PNG。

国家展示视频通过下方的 AI 十轮流程生成，分辨率 2560 × 1440，60 fps。九个讲解图层各标两处时全片 119.5 秒，每多一处增加 4 秒。片头逐层揭开所选国家的地图，再反向铺回各图层。更新后请重新构建并重启 Studio 服务，再刷新页面。

## 为架空国家准备国情底稿

在本项目中用 [`$nomos-country-brief`](.agents/skills/nomos-country-brief/SKILL.md) 将疆界、历史假设和已有设定写成一篇可独立阅读的国家介绍。可以直接说「用 $nomos-country-brief 写低地联合国的国情底稿。三国从关税同盟走向联邦，首都在布鲁塞尔，只纳入欧洲部分。讲清地方为什么同意联合，以及居民生活怎样改变。」

底稿可单独修订。需要制片时，把正文作为下方 `start` 的 `setting`，与对应的 `selection` 一起传入。正文含换行、空白和标点最多 4000 个 Unicode 码点。技能本身不启动视频任务。可查看[低地联合国示例](.agents/skills/nomos-country-brief/references/lowlands.md)。

## 用 MCP 制作国家视频

构建并启动 Studio、Core，并在 Core 挂载拍照模式和提供音乐目录的模式。客户端连接 `http://127.0.0.1:8047/mcp`，用支持图片、音频内容块的 AI 调用 `nomos_country_video`。模型在客户端读图写稿，无需把模型密钥交给地图服务。

1. 基准国家可直接发 `{"action":"start","country":"DEU"}`。手动改界或新建国家时，在 2000 年基准拍照页选好国家，点「将选区交给 AI」，复制编号给 AI，用 `{"action":"start","selection":"选区编号"}`。此后的地图改动不影响已保存的选区。可在 start 的 `setting` 填入用户给定的首都、语言、历史和制度等设定，最多 4000 字。
2. 用返回的 `session` 调 `status`。准备完成后，先读完整地图，按时间顺序讲清国家怎样形成、哪些事件改变或确认了图中边界。现实国家核实史料，在 `notes` 留出处。改界和架空国家按用户设定与最终选区写。首轮示例为 `{"action":"fill","session":"会话编号","stage":"complete","nativeName":"Deutschland","flag":"de","lines":["二战后，盟国分区占领德国。","1949年，西德和东德相继成立。","1990年两德统一后，德国与波兰","签约确认奥得河—尼斯河边界。"],"notes":"战后分治与统一 https://www.deutschland.de/en/fall-of-the-berlin-wall-1989 ，德波边界条约 https://www.bundestag.de/parlament/geschichte/19900621-kalenderblatt-garantieerklaerung-700574"}`。国旗可选两字母代码或 `{"stripes":["#224466","#F5E6BA"],"vertical":true}`。
3. 每次读返回的新图，再用对应的 `stage` 和 `lines` 填一轮。国家简介至少 50 字，最多 4 行。地形、水文、景观、区划、人口、民族、经济、城市、外交各至少 100 字，最多 8 行。每段只合计 `lines` 中的正文，标点计入，空白不计。每行至多 17 个字符。各轮返回 `minChars` 和 `maxLines`，旧稿不足时先补写。用 `read` 加 `stage` 重看，重新 `fill` 可修改。遵照 `context` 和 `help` 写本轮文案。可在 `notes` 留下本轮依据、推演设定和算式，最多 4000 字，不进入成片。重填正文时同步重填底稿，省略会清除该轮旧底稿。架空国家使用第三人称，虚构部分在底稿标明。
   国家简介常驻，无需地图标注。其余九轮在 `fill` 中同时传 `markers`，根据参考图和文案依次选至少两个不同位置。每项用 `name` 写5 至 10 字的标题，用 `detail` 写标题下的一行小字解释，至少 20 字，最多 22 字。标题和解释均计标点，忽略空白。说明该地点与本层主题的关系。用 `lon`、`lat` 填经纬度（十进制度）。每个标注共 4 秒，含运镜、阅读和淡出。先显示说明卡，0.25 秒后镜头向事件坐标移动，停稳时根据最终国土面积放大至本轮全景的 1.5 至 5 倍。国土面积达到 100 万平方公里时保持 5 倍，换点时最多回拉 6%。目标可以在初始画外，定位点按真实坐标入画。每层结束前镜头平滑拉回全境，切换图层期间保持全境，下一层按同样节奏先标注再推近。左下角正文持续显示。只改选点或补写小字时重传该层完整列表即可，原文和底稿保留。
   `{"action":"fill","session":"会话编号","stage":"cities","markers":[{"name":"台伯河畔的罗马","detail":"意大利首都罗马依河而建，古老的桥梁连接两岸。","lon":12.496,"lat":41.903},{"name":"意大利北部的米兰","detail":"米兰是意大利北部重要的金融中心和时装之都。","lon":9.19,"lat":45.464}]}`

   地形轮读取 `terrainShares`，按面积降序列出平原、丘陵、山地、高原。`percent` 已是百分数。正文点出占比最高的一类及其估算比例，再按最终疆界核实最大平原、最高峰及海拔、特色地貌和成因，按讲解顺序标注。盆地等特色地貌写在正文。左下角自动绘制同一组占比的饼图，图例不计入字数。收到 `terrainWarning` 时省略比例和图表。

   水文轮的境内河长前八名、最高可用境内平均流量和河段标注候选由 NomosData 自动按最终选区生成，并写入草稿与导出成片。MCP 返回 `rivers`、`maxFlow`、`riverSource`、`riverEstimated` 和 `riverWarning`；不必手填排名。图表明确标为估算，流量仅在存在可用境内 HydroRIVERS reach 时显示并标明模型估算。缺失数据会给出警告，不能据空结果称境内无河。仅在核实到更可靠来源时，才传 `rivers` 与 `riverSource` 更正；旧稿已有核实手填排名会保留。架空或改界选区使用当前疆界重新计算，不套用原国排名。正文仍需核查河名、流量测站、降水期和母亲河称谓；依据记录在 `notes`。

   景观轮排在水文之后。用 `landscapeShares` 中的 `percent` 介绍主要景观的面积占比，左下角同步显示饼图。先讲气候带，再讲主要景观与分布、具名特色景观、保护地和代表性遗产。根据最终疆界核实保护对象及遗产类别，标注对应地点。收到 `landscapeWarning` 时保留讲解并省略比例和图表。

   景观占比取自本地景观场清单所列的 [Sentinel-2 土地覆盖分类](https://www.arcgis.com/home/item.html?id=785c6233e32843f3b7b1ed43427d3387) 2024 年源图（Impact Observatory、Microsoft、Esri，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。按选区和网格面积汇总，属于遥感估算。

   区划轮 `divisions` 在景观底图上只加省界，不填色。柱状图按最终选区内的面积展示一级行政区前八，读取 `divisionStats.areaTop`，单位为平方公里。正文点名面积最大的 `largest`，再选两三个省、州或大区讲特色产业、产品和地方特点。

   人口轮 `population` 紧接区划。境内显示 2025 年 GHS-POP 人口密度，颜色从浅黄到深红，境外保持普通底图。原区划轮的人口柱状图移到本轮，按 `divisionStats.top` 展示总人口前八。正文介绍人口最多的一级行政区、人口密集与稀疏的地方及成因。两榜独立计算，不足八区按实展示。收到 `divisionWarning` 时按提示省略缺失的名次和数字。旧稿用 `read` 刷新参考图，补写人口正文和标注，核对区划原文。

   民族轮 `ethnicity` 在人口之后。现实美国本土、阿拉斯加、夏威夷与波多黎各按美国人口普查局 2020 小区图自动生成地图和饼图。省略 `ethnicity` 参数，仍需提供正文、两处标注和含官方链接的 `notes`。按 `officialSupplement.scope` 讲解，色块表示小区内人数最多的种族或族裔类别，不保证超过半数。

   其他地区用 `ethnicAreas` 查聚居区候选，`ethnicContext` 查补充代表点。核实后按组填 `regionIds` 或境内代表点 `lon`、`lat`。匹配的饼图扇区取地图色系，重色用深浅区分。介绍主体民族、构成、交往与合作。涉及矛盾和分离主义须核实地区、组织、时期及现状。至少两处标注。民族轮 `notes` 必填，现实国家要留资料链接。

   - 现实国家首选 [联合国统计司 POP 26](https://data.un.org/Data.aspx?d=POP&f=tableCode%3A26)。核对地域、分组、统计年份与脚注。适用时填 `ethnicity.basis=un`，按 `ethnicTable.groups` 原顺序填写中文名和位置，比例由人数计算。
   - 缺项或口径不符时查联合国承认的该国政府官方统计，填 `government`、出处链接 `source`、年份 `year`、原因 `reason` 和合计 100 的各组 `percent`。只有官方不区分民族时才填 `undivided`，同样留依据，不传分组，展示全国人口合计。若已提供 `officialSupplement`，核实后可使用该表的 `basis`，沿用原分组名称和顺序，仅添加位置。缺凭据时先补证据再导出。
   - 架空用 `fiction`，按设定给出合计 100 的比例。聚居参考图使用 [GeoEPR 2023](https://icr.ethz.ch/data/epr/geoepr/beta.html) 和 [HEG 2020](https://icr.ethz.ch/data/heg/)，仅在最终选区内使用独立民族场。境外保留普通政区底图与城市名。区域记录优先，欧洲族群分布和全国分布依次补缺。全国分布不代表当地多数。使用此图形须遵守 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)。未匹配时按核实的代表地点标注。面积不参与人口计算。

   经济轮按最终疆界内各一级行政区的经济场面积积分占全国积分的比例展示前八。读取 `divisionStats.economy`，依次讲总量最高的 `top[0]`、最低的 `weakest` 和人均最高的 `highestPerCapita`。人均指数以全国平均为 100，不能当作 GDP 或居民收入。收到 `regionalEconomyWarning` 时省略排名和积分。

   写稿时主动联网核实经济质量和两三个地区的特色产业，选择对应的产业基地作标注。优先采用覆盖各地的同年评价。只有单项数据时讲清哪项领先，不推断综合质量第一。把来源链接、年份和指标记在 `notes`。

   城市轮读取 `cityStats.top`。用 2025 年人口场统计最终疆界内的连续城区，跨省连片合并，选人口达到 5 万的前八。柱状图采用连续城区口径，不能套用行政市或都会区数字。首都即使未上榜也要讲，结合最大城区和两三座著名城市介绍历史、地标及分工。按坐标查证译名，需要时在 `fill` 里按原顺序传整组 `cityNames`，只改榜单名称。收到 `cityWarning` 时省略排名和数字，仍可讲首都与当地聚落。

   外交轮 `diplomacy` 在城市之后。先在原位用半秒换图，再用 2.5 秒边拉远边转动 5°，停半秒后显示首个事件。说明卡显示 0.25 秒后向邻国推近，事件结束回到周边全景。地图只对最终选区的陆邻和估算隔海距离在 300 公里以内的邻国显示态度，蓝色为本国，灰色为未评级。先看 `neighbors` 和未评级的参考图，至少两个事件讲清不同邻国怎样看待本国及原因。标注须放在邻国境内，只有一个邻国时用其两个地点，没有邻国时用本国两个外交地点。正文区分国际评价、本国居民对外来者的态度和国际化程度，留存调查年份和样本范围。

   `fill` 时传 `diplomacy`、正文、标注和 `notes`。在 `diplomacy` 中填 `basis`、指标短名 `metric`、`ratings`。每项用 `iso` 和 `score` 表示该国对本国的评价（−100 至 +100）。全球可比样本中正向最高、负向最低各取四国，缺项不补。更新评分会重绘外交参考图，用 `status` 等待，再用 `read` 核对。

   - 现实先用政府权威资料 `government`，再用权威跨国调查 `survey`，再查第三国资料 `thirdCountry`，优先美国、中国。须填 `year`、原文链接 `source`。写稿 AI 负责核实同年同口径数据，底稿记录来源、计算和本国居民态度的证据。缺测不记为零。全无可比数据时用 `unavailable` 和空数组，保留检索依据。
   - 架空国家用 `fiction`，按设定和民众感受推演，涵盖全部邻国和全球榜单候选，底稿说明理由。画面注明架空推演。

   `cityLabels` 是境内标注样本。改界后 `economyShares` 按来源国给出最终选区的经济场积分占比。缺少同口径地区 GDP 时，用核实的同年同币种各来源国 GDP 乘对应占比再求和，标为估算。仅权重由服务计算，统计数由客户端 AI 核实与换算。人口须另行核算。
4. 十轮完成后，按返回的 `durationSec` 选择合适曲长。单次试听最多 60 秒，调用 `nomos_music`，先 `{"action":"list","country":"ITA"}`，再 `{"action":"listen","track":"返回的 relPath","startSec":0,"durationSec":60}`，听过再选择。回到 `nomos_country_video` 调 `select_music`，传 `session`、`clipId`。
5. 调 `export` 并轮询 `status`，两步都传 `session`。完成后返回本地文件路径和下载路径，以及已有封面的 `coverPath`、`coverPath4x3`。拍照模式按可用处理器和内存启用一至三路渲染，首次准备时进度可能暂时为零。各路通过临时本机回环连接按帧号交给同一个编码器。准备和编码期间可 `cancel`。工作草稿在 `b-Code/exports/film-drafts`。每次成功导出会在 `z-单国介绍/<国名>-<日期>-<时间>-<编号>/` 保存一部 MP4、两张封面、文案、配乐、十张参考图、草稿和场景快照。旧版成片仍支持按原链接下载。

### 改界后的首都与国旗

拍照页、导出的图片、视频参考图和成片都按最终疆界选首都。接收国优先保留原首都。多个国家组成新国家时，默认从境内原首都中按人口选一个。失去首都的国家先找境内大城市，再找小城市，同级优先人口最多者。没有城市记录的地区不画首都。撤销改界会重新计算。

如果设定明确了首都，在 `start` 传入 `"capital":{"lon":4.333,"lat":50.834}` 可指定布鲁塞尔。坐标须在目标国家某个城市中心 15 公里内。低地联邦在首轮 `fill` 使用 `"flag":"lowlands-lion"`，视频和两种封面都使用[金狮双波旗](b-Code/modes/country-photo/lowlands-lion.png)。

### 单国视频封面

Studio 用国家简介的全境参考图、选区轮廓、国名与旗帜生成 `cover.jpg`（16:9，1920 × 1080）和 `cover-4x3.jpg`（4:3，1440 × 1080）。两张共用同一构图，窄版居中裁切。无需启动 Battle。

在项目根目录构建后，可用下方命令为已有成片补做封面。指定目录须含 `scene.json`、`draft.json` 和 `参考图/1-国家简介.jpg`。重跑会替换两张同名封面，保留视频和其他资料。

```powershell
npm --prefix b-Code run render:cover -- --folder "z-单国介绍/<成片目录名>"
```

2000 年基准地图中，海外选区单独点选。可从拍照页的 `GET /country-photo` 读取三字码及所属国 `parent`。例如 `NLD` 取荷兰欧洲本土，`XBO` 取荷属博奈尔。整国并入默认不包含已拆出的地区，需要时逐一追加。若同一镜头无法容纳离散选区，建议分片生成。水文轮核实自动流量错配时，在 `notes` 记录原因并传 `omitFlow:true`。

## 快速命令

```powershell
npm --prefix b-Code run check
npm --prefix b-Code test
npm --prefix b-Code run build
node b-Code/dist/server.js
# 在另一终端执行
npm --prefix b-Code run render:map -- --country ITA --dusk
```

## 验证

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\b-Code\Test-ProjectContract.ps1 -Instantiation
```

## 保留内容

### logo与作者

- 作者：pinavia
- ![logo](./Logo.png)

### 学习许可与权利保留

- 本项目允许个人、学校和研究者进行非商业性的学习、研究和引用。
- 未经著作权人书面许可，不得将项目内容用于商业开发、产品制造、商业服务、商业宣传、投标交付、毕业设计成品交付或再授权。
- 不得删除作者、来源、版本历史和第三方许可证声明，不得将本项目或其衍生成果宣称为与作者无关的原创项目。
- 软件源码适用 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/)；机械模型、PCB、原理图、图片、文档、Unity 工程和其他非软件资料适用 [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/)。
- 第三方组件、模板、元件库、外购件模型和工具仍受其原始许可证约束；本声明不扩大作者对第三方内容的权利。

商业使用、产品化、公司内部长期使用、转让或排他性授权需另行取得著作权人的书面许可。
