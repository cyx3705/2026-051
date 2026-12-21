---
name: nomos-battle-video
description: 在 Nomos 对战模式中导演架空对战视频。用于开局或续局、按遥测逐轮推演、编写战报、安排外交与停战划界、回放、配乐、导出或补做对战封面。仅讨论选题时不启动战局。
---

# 架空对战导演

先分清选题、试推一轮、续局、和约预览与完整制片。只讨论创意时参考[选题库与制作进度](../../../b-Office/国家对战架空剧本选题库.md)，交付故事前提、各方动机与可能的转折，不启动战局。

**AI 只给目标和叙事，战线与剧本由引擎生成。** 禁止自行编写、拼接、修改或输出 `.nomos`、`.nomos.json` 剧本。每轮单独发一次指令，禁止在脚本或命令中预排、循环发送多轮进攻。宿主只维护一份活动战局 `current.nomos`，多期制作须串行。

## 找到当前战局

使用 052 NomosCore 当前挂载的 MCP（默认 `http://127.0.0.1:8047/mcp`）。已知入口可直接调用，缺少入口时用 `nomos_modules` 的 `list` 检查 `battle`，不要另起服务。用顶层 `nomos_system_status` 查活动战局、已存草稿和任务，避免开新局覆盖用户进度。

战局操作统一走 `nomos_battle`，未知操作用 `{"action":"list"}` 查名称，可按 `group` 筛选或用 `verbose:true` 附说明。已知操作可直接调用，需查参数时用 `{"action":"describe","operation":"nomos_attack_city"}`。执行时外层固定为 `call`，业务参数放在 `arguments`。以下示例只查国家。

```json
{"action":"call","operation":"nomos_list_countries","arguments":{"filter":"西班牙|葡萄牙"}}
```

- `filter` 可用 `|` 合并查询。ISO 三字码如 `ESP` 精确匹配，其他按中英文名称或 ID 子串匹配。开局取结果里的英文 `id`，如 `red:["Spain"]`、`blue:["Portugal"]`。`nb` 只作邻近候选，陆地接壤另核。
- 续做时优先沿用目标战局，需要恢复才用 `nomos_resume_battle` 指定已核对的 `folder` 或当前草稿。回看用 `nomos_step_or_seek` 的 `seekTo`，`rewindTo` 会截断后续，不能用于普通预览。
- 新局用 `nomos_start_battle`，默认 2560 × 1440、60 fps。按目录 ID 给 `red`、`blue`。需要战前叙事可用 `scenario: "peacetime"`，记录外交、分裂或合并，等 `t > 0` 后用 `nomos_switch_faction` 的 `assign` 指定双方及 `declaration`。使用引擎的 `auto` 跟踪镜头，不锁定坐标。
- 配乐经 `nomos_list_bgm` 查找、`nomos_listen_bgm` 试听目标区间，再放入开局 `music` 或用 `nomos_set_bgm` 设置。

## 每次只推一轮

1. 开局 `red`、`blue` 是控制百分比，候选看 `cities` 各对象的 `city`、`side`、`km`、`tier`。推进后 `red`、`blue` 才是按距离排列的城市数组，控制百分比在 `shares`。候选已过滤距战线不足尺幅 2% 的城市。结合地形、双方态势和外交变化设计拉锯，在同一轮安排推进与反扑，允许关键城市反复易手。目标可持续推进至易手，不能把进攻指令写成已占领的结果。
2. 单次 `nomos_attack_city` 的 `attacks` 至少覆盖 10 座不同城市，每项填 `city`，可指定进攻方 `side`。本轮固定 20 秒，至少 4 条战报在轮内开始显示。战报用 `title`、`text` 写明具体国家、政权或联军和事件，禁止使用“蓝方”“红方”“蓝军”“红军”作代称。事件不叠加，间隔至少 1 秒。优先让引擎排期，手填 `delaySeconds` 时推进启动间隔最多 3 秒，含轮尾及跨轮。
3. 推进传 `expectedRevision` 为上次 `live.revision`，需要严格版本匹配时加 `autoRebase:false`。回执 `t` 是当前秒数，`orders`、`situations` 是剧本累计指令和战报数，`captured` 是观测到的易手城市。候选消失本身不能证明易手。回执完整时直接决定下一轮，省去系统诊断。旧版只有候选时用 `nomos_system_status` 查版本。只要求一轮就汇报本轮并停止。遇到版本冲突、超时或目标不足，先查当前进度与实际回执，不盲重发、不补造城市。

## 外交与转折

- 用 `nomos_write_chronicle` 记录转折，改盟用 `nomos_switch_faction`，单独媾和用 `nomos_separate_peace`。涉及版图或地名时，按需调用 `nomos_split_country`、`nomos_merge_countries`、`nomos_rename_city`、`nomos_set_capital`，后续战报沿用回执里的新名称。
- 支持 `mapMarker` 的操作可传布尔值、图标类型或对象。宣战、投降、和约可用 `war_decl`、`surrender`、`peace`。自定标记时按该操作的 `describe` 选择 `marker`、`country`、`targetCountry`、`title`、`point`、`to`、`scale`。

## 停战划界

- 用 `nomos_redraw_provinces` 预览省级草案，需要时再用 `nomos_redraw_counties`、`nomos_cut_county`。临时标签只配套当次图片的 `view`，切割坐标用 EPSG:3857 米。用 `nomos_settlement_status` 核实草案，区分草案的 `session`、`revision` 与共享战局的 `expectedRevision`。
- 只要预览就保留草案。按任务用 `nomos_finish_settlement` 的 `confirm` 或 `cancel`。签约后仍要合并或迁都时传 `continueAfter: true`，已停战且要继续推演时用 `nomos_continue_battle` 转为阶段条约。

## 导出与交付检查

- 只要求回放或预览时不导出。先用 `nomos_list_exports` 核对目标目录，同名重导会覆盖已有成果。续导先核对 `folder`、`resume` 和原片配置。
- 确认目标战局后，导出走**顶层** `nomos_compile_video`，用 `taskId` 调 `nomos_task_status`（`verbose: true` 看封面），取消指定任务用 `nomos_cancel_task`。队列占用时先查原任务，不重复提交或取消他人的任务。
- 等待成功回执并核实 `output`。以含 `[架空对战]` 前缀的完整片名为 N，在 `z-视频/N/` 核对 `N.mp4`、`N.jpg`、`N-4x3.jpg` 和 `video-info.json`。表单须满足 `schemaVersion: 1`、`kind: "battle"`、`title === N`。默认生成双封面，单独补图用 `nomos_generate_cover` 传 `folder`，检查横版与 4∶3 构图，保留原 MP4。
- 交付时给出续做所需的 `folder`、任务编号、实际路径和未核实项。区分已提交、编码完成和已审看画面。发布须另有明确授权。
