# Studio tools

## Reuse a product and its selling points

Open **Product library** on the projects page. Add the SKU, specifications, audience, limitations, photos and source for each claim. Mark facts you have verified. Select the claims for a particular audience and save a named set. Editing a claim, benefit or source resets its review status. Duplicating a variant clears the SKU and offer.

In a new project, open the library above the chat input. Find a product by SKU, keyword or set name. Select a set, check the preview and use **Insert into chat**. The text stays editable until you send it. Another selection replaces the product block and preserves the surrounding brief. Import photos separately and check existing attachments after a switch. Offers are opt-in and excluded after the last valid local date. Drafts already inserted do not update automatically.

Records live in this browser profile and origin, independently of projects. Export a single product as a plain `.product.json` file to move it to a different device. It includes all notes, pending claims and photos. Share it only with trusted recipients. Imported claims require review. Each product supports 30 claims, 20 sets and up to 6 PNG, JPEG or WebP images totaling 6 MiB.

Run `npm run verify:new-features` to check selection, offer expiry, draft replacement, transfer, duplicate SKUs and conflicting updates.

## Review an edit plan

Use the people icon in the Agent panel header to open **Team plan**. Select Codex or a configured API model, enter a brief and choose the roles to run. Use **Selected clips only** to narrow the scope. Check individual changes, then apply. Undo restores the whole batch.

Try “Correct the title typo, use a 40 px font, set the music to −12 dB and shorten the title to 2 seconds.” Check the text, mix and duration but leave the font size unchecked. The inspector should show the original size. Shortening a clip preserves subsequent start times and can leave a gap.

| Role | Input and proposed changes |
| --- | --- |
| Copy | Short editable text |
| Layout | Font size, uniform scale and opacity |
| Mix | Gain on audible clips without volume keyframes |
| Pacing & trims | Clip intervals and explicit requests to shorten eligible clips from the end |

Each selected role makes a separate model request. Two can run at once. Each sees the brief, clip aliases, timing and its own fields. File paths, clip names and the original media are excluded from the automatic context. The workers cannot see the picture or hear the mix. Avoid including sensitive information in the brief.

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

在 Agent 模式点击面板顶栏的双人图标，打开「协作方案」，按需选择文案、画面、混音和节奏。每个分工独立请求当前模型，最多两路并行。勾选要执行的建议，未选项保持原样，一次撤销可恢复。节奏分析仅在明确要求时提出片尾裁剪，不后移或前移其他片段。

工程卡片下载含素材的 .ccproj，换电脑后用「导入工程」恢复。素材区的导入菜单提供「手机传素材」和「NAS、SMB 与云盘」。请先在操作系统挂载网络共享或同步云盘。多选机位后右键「仅按音频波形同步」，配乐右键「配乐适配至画面结尾」。在运动跟踪里选择「四角平面跟踪与屏幕替换」，按左上、右上、右下、左下标记后预览并应用。

项目页打开「商品资料库」，建档后逐项核实卖点，勾选后保存组合。进入其他工程，在 AI 输入框上方按货号或组合名查询，预览后填入草稿，商品图单独导入。报价需主动勾选，填入时已过期的报价自动排除。换电脑请单独导出商品文件，其中包括原图和未核实的卖点，导入后要重新核实。
