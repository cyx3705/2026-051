# NomosStudio

> Nomos 生态的历史地图视频项目工作流、120m 地形超分服务与全境制图小工具集。

项目编号：`2026-051`。继承模板：`0000-001-AIReady`。

本项目从 `2026-047-Nomos` 拆分独立而来，专注于两件事：
1. **历史地图视频**：历史项目校验、时间轴/月度事件回放、`120m` 地形超分推理与训练，以及正片项目（如 `z-正片/1-美国西进/`）。
2. **制图小工具**：全境单帧海报渲染（`Render-Map.ts`）。

历史地图在 `2026-053-NomosBattle` 上同源读取 `2026-052-NomosCore` 的历史疆界。全境单帧出图也使用 NomosBattle（默认 `http://127.0.0.1:8053`，由 `NOMOS_RENDER_URL` 或命令行 `--port` 覆盖）。Studio 通过 `NOMOS_DATA_DIR`（默认同级 `../2026-050-NomosData/b-Data`）只读访问地图数据。

启动 NomosBattle 后，点击地图右上角的「历史地图模式」。也可以直接打开 [美国西进](http://127.0.0.1:8053/?history=westward-expansion)。

「拍照模式」沿用地图当前的历史日期或 2000 年基准。左键选定或在右下角新建出图国家，选择并入方式后右键并入省、县或整国。右下角可查看出图日期、选择图片尺寸并下载最高 7372 × 8192 的 PNG。

## 快速命令

```powershell
npm --prefix b-Code run check
npm --prefix b-Code test
# 全境出图前启动 2026-053-NomosBattle（默认 8053）
npm --prefix b-Code run build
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
