---
name: cut-review
description: |
  AI 审片工作流：用成片抽帧、可选的音频试听与导出 QA，对当前时间线做有证据的审片，并把可执行修改落成编辑操作。Use when the user asks to 审片 / review the cut / check the edit / 成片质检 / QA the video / 交付前检查, or wants a second pass over a finished or nearly finished timeline with captions, motion graphics, transitions, colour or audio. Uses view_timeline_frames, view_asset_frames, listen_media, transcript/caption reads and verify_export.
user-invocable: true
---

# AI Cut Review（审片）

审片对象是**当前时间线的成片**（含字幕、MG、转场、调色与混音），不是源素材本身。源素材只在定位问题时用 `view_asset_frames` 核对。

## 流程

1. **读工程**：`read_project` 获取活动时间线、时长、帧率、字幕与音轨；`read_transcript` / `read_captions` 获取文本与时间范围。已有导出时先 `read_export_history`。
2. **技术 QA（确定性）**：对最近一次完成导出运行 `verify_export`（或先 `submit_render_job` → `track_export`），检查黑帧、冻结帧、长静音、音频峰值、流信息与字幕安全区。审片最多触发一次渲染，不重复导出。
3. **画面抽样**：`view_timeline_frames` 第一轮用 `layout: "contact_sheet"` + 较小 `fps`（或 `count`）看全局；第二轮对可疑区间用 `fps: 2–10`、`resolution: 512–1024` 精查，切点用 `cuts: true` 看两侧，翻页用 `fromSeconds: nextStart`。这里的秒/帧都是**时间线绝对坐标**。
4. **听觉抽样**：当前模型支持音频输入且工具可用时，用 `listen_media`（`timelineId: "active"`，或具体 timeline id）每次最多 12 秒，续听 `fromSeconds: nextStart`；源素材问题用 `assetId`/`itemId`。重点听切点是否突兀、音乐是否压人声、响度突变、口误/重复 take、静音空拍。**转写文本不是“听过”的证据**；模型不能听或读图时，在报告里写明哪些维度未验证。
5. **结构化结论**：每条问题包含 `severity`（info / warn / blocker）、时间锚点（秒或帧）、`evidence`（帧时间、音频区间、转写字范围、QA issue code）、`finding` 与 `suggestion`。只写能指回时间线证据的结论；输出最多 8 条最影响交付的问题，按严重度排序。参考 `references/report-template.md`。
6. **修复（仅在用户要求或同意后）**：用现有编辑工具做最小修改——停顿/口误用 `edit_gap` / `delete_text` / `remove_silence`，切点与节奏用 `split_item` / `set_item_timing` / `move_item`，字幕用 `edit_captions`，音量用 `normalize_loudness` / `update_item_props`，画面变换用 `edit_item` / `update_item_props`。改完用 `view_timeline_frames` 与 `verify_export` 复核；分批修改，保留可撤销路径。
7. **交付结论**：分“通过 / 待修清单 / 可选优化”三段。用户只要报告时就只报告，不改工程。

## 证据与成本

- 默认预算：视觉 ≤ 3 轮、听觉 ≤ 6 段、导出 ≤ 1 次；需要更多时先说明再继续。
- 看不清或听不到就标注“未验证”，不要推断；不要用转写片段冒充画面/声音证据。
- 只处理成片层面的问题；发现源素材坏损时提示用户，不擅自替换素材。
- 不做笼统的“看起来不错/节奏很棒”；每条都要有锚点与下一步。

## 常见检查维度

- 节奏与跳剪、重复 take、开头 3 秒、结尾拖沓
- 字幕与语音一致性、错别字、超长句、遮挡人脸/安全区
- 音频峰值、静音、音乐压人声、声道/响度一致性
- 黑帧/冻结帧、构图与主体可见性、转场规律、调色一致性
- 与用户目标、目标平台比例和时长的匹配
