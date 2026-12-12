# NomosStudio

> Nomos 生态的历史地图视频项目工作流、120m 地形超分服务与全境制图小工具集。

项目编号：`2026-051`。继承模板：`0000-001-AIReady`。

本项目从 `2026-047-Nomos` 拆分独立而来，专注于两件事：
1. **历史地图视频**：历史项目校验、时间轴/月度事件回放、`120m` 地形超分推理与训练，以及正片项目（如 `z-正片/1-美国西进/`）。
2. **制图小工具**：全境单帧海报渲染（`Render-Map.ts`）与拍照模式的国家展示视频。

在 Core 的 `b-code-宿主/runtime/modes.json` 的 `modes` 数组加入 `../../../2026-051-NomosStudio/b-Code/modes/historical-map` 与 `../../../2026-051-NomosStudio/b-Code/modes/country-photo`。构建 Studio，启动 8051，再启动 Core 或刷新现有页面。底图默认使用 `http://127.0.0.1:8047`，可用 `NOMOS_RENDER_URL` 指定。数据通过 `NOMOS_DATA_DIR` 或同级 `../2026-050-NomosData/b-Data` 只读加载。

打开 [美国西进](http://127.0.0.1:8047/?mode=historical-map&history=westward-expansion) 或 [拍照模式](http://127.0.0.1:8047/?mode=country-photo)。视频导出需要 Playwright 的 Chromium 和 PATH 中的 FFmpeg，输出至 `b-Code/exports`。

「拍照模式」沿用地图当前的历史日期或 2000 年基准。左键选定或在右下角新建出图国家，选择并入方式后右键并入省、县或整国。右下角可查看出图日期、选择图片尺寸并下载最高 7372 × 8192 的 PNG。

**德国循环视频**　在 2000 年基准地图上左键选中德国，保持疆域未编辑，点击「导出视频 MP4」。准备图层后显示编码进度，可取消。完成后自动下载，原片保留在 `b-Code/exports`。视频固定为 60 秒、2560 × 1440、60 fps，沿用当前地图细节精度。首次升级需重新构建并重启 Studio 服务，再刷新页面。

片头保留统一地图原貌。德国境内的图层沿斜线逐层揭开，露出关闭图层后的原生底图。随后反向铺回，依次介绍地形、水文、景观、经济、城市和联邦州。经济介绍采用 2025 年统计数据，地图经济场仅示意空间分布。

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
