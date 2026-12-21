---
name: nomos-history-video
description: 在 Nomos 历史地图中制作或修订历史正片、编排事件与右栏、拍摄事件局部图、预览镜头、导出事件切片或整片、补做正片封面。适用于《昭昭天命》等历史专题。
---

# 历史地图正片

先确定专题、时间范围和交付物。只查史料、改稿或预览时停在对应步骤。

使用 052 NomosCore 当前挂载的 MCP（默认 `http://127.0.0.1:8047/mcp`）。先查工具目录，缺少入口时用 `nomos_modules` 的 `list` 检查 `historical-map`，不要另起服务。可直接调下列工具，也可用 `nomos_historical_map` 的 `list`、`describe`、`call`，把工具名放进 `operation`，参数放进 `arguments`。

## 找到剧本和证据

1. 用 `nomos_list_history_projects` 查专题，用 `nomos_open_history_project` 传 `id` 取得 `projectPath`、编排后的 `project` 和 `previewUrl`。修改原稿时按路径读源文件，避免把运行时生成的镜头写回。不要把片名、专题编号和事件编号混用。
2. 用 `nomos_history_events` 查事件。带 `id` 查本片，省略它可按 `series`、`from`、`to`、`query` 查共享事件场，按 `next` 续传 `offset`。北美地块证据另查 `nomos_history_land`。核实史料，分清签署、生效、宣称和实控日期，注明估计范围。
3. 新片在 `z-视频/[正片]<片名>/script.json` 直接写时间轴。保留旧片已有的 `project.json` 格式，同目录只能有一种剧本。按[专题字段示例](../../../README.md#复用历史地图专题)填写唯一的 `topicId`、政权 ID `regionCountry`、起止日 `startDate` 和 `endDate`，以及 `direction.home` 三字码和 `direction.windows` 西南东北经纬度。可省略 `title`，填写时去掉目录前缀。
4. 用 `direction.series` 引用共享系列，或在时间轴写 `events`，逐条核对唯一 `id`、`date`、`title`、`coordinates`（经、纬）和 HTTPS 史料 `source`。按需补 `description`。用 `direction.markers` 关联入镜事件，`changes` 只做变化提示，不能改变宿主归属。仅美国地块专题使用 `records: "us-land"`。

## 右栏、插图与镜头

- 同目录 `sidebar.json` 保存原稿。用 `nomos_history_sidebar` 传 `id` 和可选的 `date` 查阅，或只传 `sidebar` 校验。浏览器本机稿不会自动交给 AI 导出。临时覆盖在导出时显式传 `view.historySidebar`。
- 需要局部地图时先用 `nomos_history_photo` 传 `id` 和 `photos`，每项含 `eventId`、`heightKm`，一次最多 32 张。选用已入镜且不重复的事件，合并镜头取该条目的 `ids[0]`。按事件日拍入 `insets/<事件编号>.webp`，不覆盖同名图。再配 `direction.markers[事件编号].inset` 的 `title` 和可选 `caption`，重开专题查图。缺图时先补拍或确认替换方案。
- 修改后重新打开，用 `nomos_validate_historical_project` 校验完整 `project`。用 `nomos_history_preview` 传 `id` 和 `eventId` 或正文秒数 `time`，例如 `{"id":"westward-expansion","time":20}`。打开返回地址检查日期、旗帜、A/B/C 文字与标记、镜头遮挡和改界前后帧。正文时长看 `duration`，整片看 `filmDuration`。

## 按请求输出

- 要配乐时用 `nomos_music` 的 `list`、`listen` 试听，将 `clipId` 作为 `musicClipId`。整片从片头开始，切片沿用对应时间点。
- `nomos_export_history` 传登记的 `id` 导出整片。**切片务必同时传** `slice`，例如 `{"id":"westward-expansion","slice":{"eventId":"westward-treaty-greenville","seconds":15}}`。切片和直接传完整 `project` 的导出写到 `b-Code/exports/`，附同名 `.video-info.json`。不要同时传 `id` 和 `project`。
- 导出前核对专题目录和覆盖范围。按登记的 `id` 重导整片会更新原目录内的影片、表单和双封面。用 `taskId` 查 `nomos_history_export_status`，取消指定任务用 `nomos_cancel_history_export`。队列占用时先查原任务，避免重复提交或取消他人的任务。

## 交付检查

- 等待成功回执并核实 `output`。切片或直接传 `project` 的导出只检查视频和配套表单。登记整片以 `[正片]<片名>` 为 N，在 `z-视频/N/` 核对 `N.mp4`、`N.jpg`、`N-4x3.jpg` 和 `video-info.json`。表单须满足 `schemaVersion: 1`、`kind: "history-feature"`、`title === N`。
- 仅补封面时在 051 根目录执行 `npm run render:cover -- --folder "z-视频/[正片]<片名>"`。检查横版与 4∶3 构图，保留原 MP4、剧本、右栏和局部图。
- 交付时列出专题及任务编号、切片对应的事件、实际路径和未核实项。区分已提交、编码完成和已审看画面。发布须另有明确授权。
