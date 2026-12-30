---
name: export
description: Use when a OpenChatCut video editing or creation workflow needs export, render, download, share, final delivery, subtitle-file export, render choice, local-only asset handling, or export fallback explanation.
---

# Export

Choose one delivery path for each requested output.

- For a normal local export use `submit_export`. A completed video or audio result means the renderer produced bytes and requested a browser download. Report the filename, byte count and available media settings. Do not poll, submit a second render or claim a confirmed disk path.
- Use `submit_render_job` for a background queue, a downloadable link or a requested media-pool copy. Only this path creates a `renderId` for `track_export`.
- Keep source files local. Resolve missing media before submitting. Respect an explicit request for separate variants or a revised edit.

## Direct export

Use `submit_export` for the execution path:

```json
{
  "format": "video",
  "codec": "h264",
  "resolution": "1080p",
  "fps": 30,
  "name": "final-cut"
}
```

Video codec options are `h264` (MP4, default) and `vp8` (WebM). Video frame-rate options match the editor UI: `24`, `25`, `30`, `50`, or `60`; omit `fps` to match the timeline. Audio export is MP3: pass `"format":"audio"` and omit `codec` / `fps` unless you explicitly pass `"codec":"mp3"`.

## Background jobs

Keep the returned `renderId` for status checks. Use `saveToMediaPool:true` when the user requests a copy or the active workflow explicitly defaults to automatic materialization. Skip automatic rendering when the user asks for drafts only. Call `track_export` with that id, action `wait` and timeoutSeconds 20 once. On `waitExpired`, report the job still running and finish the turn. Check later with action `status`. For a completed job, return the provided download URL. Never resubmit a running or completed job simply to get status. For a previous synchronous export use `read_export_history` if needed.

## Other formats

For NLE XML, use `submit_export` with `format:"xml"`:

```json
{
  "format": "xml",
  "nleFormat": "fcp_xml_resolve",
  "timelineId": "abc123"
}
```

`nleFormat` values are `fcp_xml` for Premiere XML (default) and `fcp_xml_resolve` for DaVinci Resolve XML. Omit `timelineId` for the active timeline, or pass a timeline id/prefix for a non-active timeline. Read and report warnings: captions, solids, SVG, unsupported clip attributes, and unrendered motion graphics may be dropped by the XML format. Motion graphics are only represented in XML when a transparent-ProRes MG export flow supplies `motionGraphicRenderKeys`; otherwise the exporter reports them as dropped.

For media-pool source download, use `request_asset_download` on a file-backed source asset. It returns a guarded backend download URL/path for the original source media. Do not use `pull_asset` for user downloads; `pull_asset` is sandbox-only.

For subtitle files, use `submit_export` with `format:"subtitles"`:

```json
{
  "format": "subtitles",
  "subtitleFormat": "srt"
}
```

Formats are `srt` and `txt`. The export uses the captions item's actual timeline word timing, source scope, translation variants, display-text overrides, and pacing fields such as `wordsPerPage` / `maxCharactersPerLine`, and creates a durable downloadable export job. It is appropriate for downloadable subtitle files. It does not yet reuse the browser Remotion caption page planner, so visual line wrapping/page breaks are timing-correct but approximate rather than byte-identical to burned-in caption pagination. For non-active timelines, pass `timelineId` from `manage_timelines` or `read_project`.

For one motion graphic as transparent ProRes 4444, use `export_motion_graphic_prores`:

```json
{
  "itemId": "abc123",
  "filenameMode": "asset"
}
```

Prefer `itemId` when exporting a specific timeline instance, because the item carries live `propertyOverrides` such as edited text. Use `assetId` for a media-pool motion graphic; the backend will use the first timeline instance for that asset when present, matching the editor's media-pool export behavior. For several motion graphics, pass `itemIds` or `assetIds` in one call. Each motion graphic still becomes a separate durable render; use `track_export` with the returned `renderIds` to wait, then download through each returned render download path.

When preparing XML that should reference rendered motion graphics, pass `"filenameMode":"xml"` and the same `timelineId` to `export_motion_graphic_prores`, then keep the returned `motionGraphicRenderKey` / `motionGraphicRenderKeys`; after the render completes, pass those keys and the same `timelineId` in `submit_export.motionGraphicRenderKeys` with `format:"xml"`.

## Local Render (this build)

All rendering is local: `submit_export` / `submit_render_job` drive the local render service (headless Chrome over the same timeline state the editor shows), reading media straight from `/media/uploads/` on disk. There is no S3 requirement, no CLI, and no cloud job to wait on for disk-backed assets.

- `submit_export`: subtitles/XML return synchronously; video/audio also render in-call in this build (long timelines can take a while — warn the user instead of polling).
- `submit_render_job` + `track_export`: the async route — returns a `renderId` immediately, poll with `track_export` (`renderIds` / `latest` / `onlyActive`), then hand the user the returned download path.
- Assets still on `blob:` placeholders (upload in flight) are not renderable yet — wait for `track_progress` target=upload to report ready before submitting.

## Fallbacks

If a render fails because an asset's bytes are missing (placeholder never relinked, file deleted from disk):

1. Ask the user to re-link the asset in 我的素材 (离线素材横幅) or re-import the file.
2. For URL-sourced media, re-run `download_media` to restore bytes, then resubmit.

Do not tell the user they need to understand HTML-in-Canvas, Remotion, or storage internals unless debugging. Explain at product level:

- "本地快速导出"
- "素材还在上传，稍等再导"
- "需要先重新链接本地素材"

## Result Trace

Record the requested timeline, range, resolution, codec and fps. For direct exports report the returned name and size. For queued jobs retain the job id and actual status. A failed export requires an error and the recovery attempted.
