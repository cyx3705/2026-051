# NomosStudio

> Nomos 生态的历史地图视频项目工作流、120m 地形超分服务与全境制图小工具集。

项目编号：`2026-051`。继承模板：`0000-001-AIReady`。

本项目从 `2026-047-Nomos` 拆分独立而来，专注于两件事：
1. **历史地图视频**：历史项目校验、时间轴/月度事件回放、`120m` 地形超分推理与训练，以及正片项目（如 `z-正片/1-美国西进/`）。
2. **制图小工具**：全境单帧海报渲染（`Render-Map.ts`）与拍照模式的国家展示视频。

在 Core 的 `b-code-宿主/runtime/modes.json` 的 `modes` 数组加入 `../../../2026-051-NomosStudio/b-Code/modes/historical-map` 与 `../../../2026-051-NomosStudio/b-Code/modes/country-photo`。构建 Studio，启动 8051，再启动 Core 或刷新现有页面。底图默认使用 `http://127.0.0.1:8047`，可用 `NOMOS_RENDER_URL` 指定。数据通过 `NOMOS_DATA_DIR` 或同级 `../2026-050-NomosData/b-Data` 只读加载。

打开 [美国西进](http://127.0.0.1:8047/?mode=historical-map&history=westward-expansion) 或 [拍照模式](http://127.0.0.1:8047/?mode=country-photo)。视频导出需要 Playwright 的 Chromium 和 PATH 中的 FFmpeg，输出至 `b-Code/exports`。

「拍照模式」沿用地图当前的历史日期或 2000 年基准。左键选定或在右下角新建出图国家，选择并入方式后右键并入省、县或整国。右下角可查看出图日期、选择图片尺寸并下载最高 7372 × 8192 的 PNG。

国家展示视频通过下方的 AI 七轮流程生成，分辨率 2560 × 1440，60 fps。六个讲解图层各标两处时全片 123.5 秒，每多一处增加 7.5 秒。片头逐层揭开所选国家的地图，再反向铺回各图层。更新后请重新构建并重启 Studio 服务，再刷新页面。

## 用 MCP 制作国家视频

构建并启动 Studio、Core，并在 Core 挂载拍照模式和提供音乐目录的模式。客户端连接 `http://127.0.0.1:8047/mcp`，用支持图片、音频内容块的 AI 调用 `nomos_country_video`。模型在客户端读图写稿，无需把模型密钥交给地图服务。

1. 基准国家可直接发 `{"action":"start","country":"ITA"}`。手动改界或新建国家时，在 2000 年基准拍照页选好国家，点「将选区交给 AI」，复制编号给 AI，用 `{"action":"start","selection":"选区编号"}`。此后的地图改动不影响已保存的选区。可在 start 的 `setting` 填入用户给定的首都、语言、历史和制度等设定，最多 4000 字。
2. 用返回的 `session` 调 `status`。准备完成后，先读返回的完整地图，再填 `{"action":"fill","session":"会话编号","stage":"complete","nativeName":"Italia","flag":"it","lines":["意大利位于欧洲南部，","亚平宁半岛伸入地中海，","北部阿尔卑斯山间的布伦纳山口","连接意大利的南蒂罗尔与奥地利。"]}`。国旗可选两字母代码或 `{"stripes":["#224466","#F5E6BA"],"vertical":true}`。
3. 每次读返回的新图，再用对应的 `stage` 和 `lines` 填一轮。国家简介至少 50 字，最多 4 行。地形、水文、景观、经济、城市、区划各至少 100 字，最多 8 行。每段只合计 `lines` 中的正文，标点计入，空白不计。每行至多 17 个字符。各轮返回 `minChars` 和 `maxLines`，旧稿不足时先补写。用 `read` 加 `stage` 重看，重新 `fill` 可修改。遵照 `context` 和 `help` 写本轮文案。可在 `notes` 留下本轮依据、推演设定和算式，最多 4000 字，不进入成片。重填正文时同步重填底稿，省略会清除该轮旧底稿。架空国家使用第三人称，虚构部分在底稿标明。
   国家简介常驻，无需地图标注。其余六轮在 `fill` 中同时传 `markers`，根据参考图和文案依次选至少两个不同位置。每项用 `name` 写不超过 16 字的标题，用 `detail` 写标题下的一行小字解释，建议 8 至 18 字，最多 22 字。说明该地点与本层主题的关系。用 `lon`、`lat` 填经纬度（十进制度）。标注提前 0.75 秒出现。同层内镜头平滑跟随各处标注，每处保留 4 秒阅读时间。每层结束前镜头平滑拉回全境，切换图层期间保持全境，下一层的首个标注出现后再推近。左下角正文持续显示。只改选点或补写小字时重传该层完整列表即可，原文和底稿保留。
   `{"action":"fill","session":"会话编号","stage":"cities","markers":[{"name":"罗马","detail":"意大利的首都，坐落在台伯河畔","lon":12.496,"lat":41.903},{"name":"米兰","detail":"北部的金融与时装中心","lon":9.19,"lat":45.464}]}`

   地形轮读取 `terrainShares`，按面积降序列出平原、丘陵、山地、高原。`percent` 已是百分数。正文点出占比最高的一类及其估算比例，再按最终疆界核实最大平原、最高峰及海拔、特色地貌和成因，按讲解顺序标注。盆地等特色地貌写在正文。左下角自动绘制同一组占比的饼图，图例不计入字数。收到 `terrainWarning` 时省略比例和图表。

   水文轮的境内河长前八名、最高可用境内平均流量和河段标注候选由 NomosData 自动按最终选区生成，并写入草稿与导出成片。MCP 返回 `rivers`、`maxFlow`、`riverSource`、`riverEstimated` 和 `riverWarning`；不必手填排名。图表明确标为估算，流量仅在存在可用境内 HydroRIVERS reach 时显示并标明模型估算。缺失数据会给出警告，不能据空结果称境内无河。仅在核实到更可靠来源时，才传 `rivers` 与 `riverSource` 更正；旧稿已有核实手填排名会保留。架空或改界选区使用当前疆界重新计算，不套用原国排名。正文仍需核查河名、流量测站、降水期和母亲河称谓；依据记录在 `notes`。

   景观轮排在水文之后。用 `landscapeShares` 中的 `percent` 介绍主要景观的面积占比，左下角同步显示饼图。先讲气候带，再讲主要景观与分布、具名特色景观、保护地和代表性遗产。根据最终疆界核实保护对象及遗产类别，标注对应地点。收到 `landscapeWarning` 时保留讲解并省略比例和图表。

   景观占比取自本地景观场清单所列的 [Sentinel-2 土地覆盖分类](https://www.arcgis.com/home/item.html?id=785c6233e32843f3b7b1ed43427d3387) 2024 年源图（Impact Observatory、Microsoft、Esri，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。按选区和网格面积汇总，属于遥感估算。

   `cityLabels` 是境内标注样本。改界后 `economyShares` 按来源国给出最终选区的经济场积分占比。缺少同口径地区 GDP 时，用核实的同年同币种各来源国 GDP 乘对应占比再求和，标为估算。仅权重由服务计算，统计数由客户端 AI 核实与换算。人口须另行核算。
4. 七轮完成后，按返回的 `durationSec` 选择合适曲长。单次试听最多 60 秒，调用 `nomos_music`，先 `{"action":"list","country":"ITA"}`，再 `{"action":"listen","track":"返回的 relPath","startSec":0,"durationSec":60}`，听过再选择。回到 `nomos_country_video` 调 `select_music`，传 `session`、`clipId`。
5. 调 `export` 并轮询 `status`，两步都传 `session`。完成后返回本地文件路径和下载路径。准备和编码期间可 `cancel`。草稿、图层图和选定音频在 `b-Code/exports/film-drafts`，成片在 `b-Code/exports`。单个球面视角无法容纳的离散领土可能无法出图。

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
