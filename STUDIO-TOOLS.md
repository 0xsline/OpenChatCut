# Studio tools

## Reuse a product and its selling points

Open **Product library** on the projects page. Add the SKU, specifications, audience, limitations, photos and source for each claim. Mark facts you have verified. Select the claims for a particular audience and save a named set. Editing a claim, benefit or source resets its review status. Duplicating a variant clears the SKU and offer.

In a new project, open the library above the chat input. Find a product by SKU, keyword or set name. Select a set, check the preview and use **Insert into chat**. The text stays editable until you send it. Another selection replaces the product block and preserves the surrounding brief. Import photos separately and check existing attachments after a switch. Offers are opt-in and excluded after the last valid local date. Drafts already inserted do not update automatically.

Records live in this browser profile and origin, independently of projects. Export a single product as a plain `.product.json` file to move it to a different device. It includes all notes, pending claims and photos. Share it only with trusted recipients. Imported claims require review. Each product supports 30 claims, 20 sets and up to 6 PNG, JPEG or WebP images totaling 6 MiB.

Run `npm run verify:new-features` to check selection, offer expiry, draft replacement, transfer, duplicate SKUs and conflicting updates.

## Review an edit plan

Describe the review in Agent mode. The Agent chooses the roles and replies in chat for analysis. For a checklist, ask to review changes before they are applied. Check individual changes, then apply. Undo restores the whole batch. You can reopen a pending plan from the panel header.

Try “Correct the title typo, use a 40 px font, set the music to −12 dB and shorten the title to 2 seconds.” Check the text, mix and duration but leave the font size unchecked. The inspector should show the original size. Shortening a clip preserves subsequent start times and can leave a gap.

| Role | Input and proposed changes |
| --- | --- |
| Copy | Short editable text |
| Layout | Font size, uniform scale and opacity |
| Mix | Gain on audible clips without volume keyframes |
| Pacing & trims | Clip intervals and explicit requests to shorten eligible clips from the end |
| Source picture | Sampled video frames, read-only |
| Source sound | Original sound from audible video or audio clips, read-only |

When the same clips need both picture and sound analysis, the default is a single multimodal review where supported. A request for independent reviewers keeps the two inputs separate. Other assignments use a maximum of two concurrent requests. Each receives the brief, clip aliases, timing and its own fields. Only the source reviewers receive media. They inspect local uploads in the requested timeline range after accounting for trims and speed. They skip unsupported mappings such as reordered speech and multicam groups. Clip names and paths stay local.

A numbered grid preserves the mapping to each original frame timestamp. Identical images at the same timestamp can share a tile. The editor keeps one source review scope in memory for up to 90 seconds. The same question, model, scope and review mode can reuse complete findings. A new question can reuse samples. Changes to the project, selection in selected-only mode, time range or model invalidate reuse. Incomplete reviews and proposed edits never count as reusable answers.

For each source role, the budget is shared across the first three eligible clips. Picture uses up to nine JPEG frames (640 px longest edge). Sound uses up to twelve seconds in total, starting at the beginning of each requested source interval (16 kHz mono WAV at source speed). Specify a shorter time range to inspect a particular moment. These are samples of the original clips, before overlays, effects and final mixing. Unreadable clips and unsupported inputs are reported as gaps. Audio needs an audio-capable Codex runtime and model, or a compatible configured API. On macOS the audio check can use the newer Codex bundled with ChatGPT when the default CLI lacks support and no CLI path was pinned. Separate calls consume extra tokens.

A plan covers up to 80 clips. Each role can propose up to 12 changes. Cancel or retry a role independently. Refresh the timeline after edits. The coordinator checks permissions, rejects invalid or duplicate fields, verifies the document is current, and commits only the checked changes in one history entry. Locked and hidden tracks are excluded.

## Import, edit and deliver

| Goal | Where to start | Behavior |
| --- | --- | --- |
| Move a project | Project card → Download, then Import Project on the other machine | Streaming .ccproj includes media and validates file integrity. The per-entry limit is 512 MiB. Keep the source until the imported project opens. |
| Transfer from a phone | Media import menu → mobile upload | Scan the code on the same trusted network. Close the receiver after transferring. |
| Use network media | Media import menu → NAS, SMB and cloud drives | Mount a share or sync a folder in the OS first. Import a copy so disconnecting the share does not break the edit. Direct HTTPS downloads require a supported media response and browser CORS access. No storage account credentials are requested. |
| Sync cameras | Select clips with overlapping sound, right-click and choose waveform-only sync | Uses up to the first 45 seconds. Avoid silence, repetitive tones and clock drift. Automatic sync can also use existing timing evidence. |
| Fit music | Right-click a music clip and select Fit music to picture end | Arranges editable cuts and loops against the visible picture, aligns joins to beats when possible, and fades out. An occupied track or unsupported timing prevents changes. |
| Replace a screen | Motion tracking → Planar tracking and screen replacement | Mark corners clockwise from top left, choose an image or looping muted video and preview. Apply imports the rendered video and keeps source audio. Remove denoising and multicam links first. Lost corners stop the operation. |
| Recover a failed export | Export dialog | Eligible renderer failures switch routes when an alternative is available. Cancellation, storage failures and unavailable sources are diagnosed without resubmitting the same failed job. |

## Verification

- In the product library, enter a name and press Escape twice. The draft must survive. Click the backdrop, confirm discard and close the library. Focus must return to the opener. Inserting a brief should focus the chat draft instead.
- In the Agent panel, open the plan with Enter. Tab past the last enabled control and Shift+Tab past the first. Focus should stay in the dialog without activating the editor’s Ask AI shortcut. Escape should return focus to the people icon. Check the same flow with Graphite and Latte skins.

- The review coordinator and editor tests live in `src/agent/team`. Include malformed responses, disallowed edits, timeout, cancellation, selective approval, stale documents and single-step undo in regression runs.
- Chrome with GPT‑6.3 Astra returned four role responses for a text and audio fixture. A five-second solid in the editor received separate opacity and scale proposals. Checking only opacity changed it to 60%, left scale at 100%, and one undo restored opacity to 100%. Cancelling two pending requests produced zero edits. Retrying only the pacing reviewer issued one request.
- Synthetic audio with a 200 ms offset aligned at six frames at 30 fps. A ten-second soundtrack was fitted to 147 and 723 frames. The screen replacement test decoded an 18-frame, 1.5-second MP4 with audio and checked moving foreground, unchanged background and loss of tracking.
- Network import used a local picker and a controlled HTTPS response. Both images remained readable after reload and source file removal. Physical NAS devices, cloud account authentication, phone camera scanning and a second computer were outside these checks.

## 中文操作速查

在 Agent 模式直接描述需求。主 Agent 自行判断是否分工，最多两路并行。只分析时在聊天里回复。需要逐项确认修改时，勾选要执行的建议，未选项保持原样，一次撤销可恢复。节奏分析仅在明确要求时提出片尾裁剪，不移动后续片段。

可以说「只看时间线第 3 到第 5 秒，分别核对店招颜色和开场说的话」。画面与原声分工只读，按裁切和变速换算到上传的原片，每路最多取范围内前 3 个符合条件的片段，合计最多 9 帧画面、12 秒原速音频。同一批片段优先一次分析音画，明确要求独立复核时拆成两路。同一编辑器内最多保留 90 秒的取样与完整分析结果。换问题复用取样，原问题可直接复用结果。模型、时间范围、限定选区或工程变化后重新分析。样本不包含后期叠加或最终混音。听原声需模型和运行环境支持音频输入。无法读取的片段会标为缺失。

工程卡片下载含素材的 .ccproj，换电脑后用「导入工程」恢复。素材区的导入菜单提供「手机传素材」和「NAS、SMB 与云盘」。请先在操作系统挂载网络共享或同步云盘。多选机位后右键「仅按音频波形同步」，配乐右键「配乐适配至画面结尾」。在运动跟踪里选择「四角平面跟踪与屏幕替换」，按左上、右上、右下、左下标记后预览并应用。

项目页打开「商品资料库」，建档后逐项核实卖点，勾选后保存组合。进入其他工程，在 AI 输入框上方按货号或组合名查询，预览后填入草稿，商品图单独导入。报价需主动勾选，填入时已过期的报价自动排除。换电脑请单独导出商品文件，其中包括原图和未核实的卖点，导入后要重新核实。

## 人像草稿与导出检查

在 Agent 面板里要求给单人视频换纯色背景时，可以让编辑器用本地分割模型生成新素材。原始视频和原时间线不变。输入须是已上传到本地项目的可解码视频，宽高均为偶数，时长最长 120 秒，像素数不超过 1920 × 1080。背景为不透明纯色，输出使用主音轨。默认优先用可见的肩、胯和下肢判断能否使用姿态跟踪蒙版，缺少完整身形或未安装姿态模型时回退到多分类模型。分类时可选择排除被分到其他类的配件。近景可选 portrait。多分类模型缺失时会提示已回退到近景模型，明确要求排除配件时会报错。两种方式都无法保证分离多人、保留高速运动的全部四肢或去掉手持物。使用前请对照原片检查动作幅度最大的时刻。

导出到另一帧率时保留工程的剪辑时间基准，改变成片的采样帧率。直接导出会请求浏览器下载，下载被拦截时先检查浏览器记录。需要后台队列或下载链接时再使用异步导出。聊天面板在 Codex 提供最新一次输入数据时用它显示当前上下文占用，统计总消耗仍保留多次调用的累计量。

## 长任务与工具目录

人物分割每三分钟核对一次解码帧数，整段无新帧时取消转换并丢弃草稿。切换工程、替换源素材或主动取消也不会插入旧结果。服务器视频导出按实际导出区间计算并发预算，满两分钟时为每个页面预留更多内存。显式 OPENCHATCUT_RENDER_CONCURRENCY 优先。

本机 Codex 支持原生工具检索时沿用原生路径。旧客户端的大目录仅发送本轮已授权的候选名，按需查参数，执行时仍按原工具做权限、参数和音频凭据检查。用量统计核对整轮回执，不能把工具描述的字节差换算为实际节省的 token。
