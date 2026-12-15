# Generative Video Edit (改片)

Use `submit_video` with `model: "fal"` and `mode: "edit"` when the user wants to change the content of an existing video clip (wardrobe, object, style, background) while keeping the source motion. This is a video-to-video generation job, not a timeline trim or a native transition. It works only with a configured Fal key (`FAL_KEY`) and costs Fal credits.

## Model table

Each endpoint and limit below was checked against Fal's official queue OpenAPI schema for the model.

| `falModel` | Fal endpoint | Source duration | Resolution | Reference images | Audio |
| --- | --- | --- | --- | --- | --- |
| `kling-o3-edit-standard` | `fal-ai/kling-video/o3/standard/video-to-video/edit` | 3–15.05s | source 720–3840px | up to 4 (`refImages`) | `keepAudio` (Kling `keep_audio`) |
| `kling-o3-edit-pro` | `fal-ai/kling-video/o3/pro/video-to-video/edit` | 3–15.05s | source 720–3840px | up to 4 (`refImages`) | `keepAudio` (Kling `keep_audio`) |
| `wan-2.7-edit` | `fal-ai/wan/v2.7/edit-video` | 2–10s | output 720p/1080p | up to 1 (`refImages`) | `keepAudio` (`audio_setting`: `origin`/`auto`) |

Kling O3 Edit accepts prompts up to 2500 characters. Wan 2.7 Edit's schema exposes no prompt length limit. Luma Ray 2 Modify and Decart Lucy Edit Pro were retired on 2026-11-05 and are not in this table.

`submit_video` edit mode does not expose output resolution selection. Wan 2.7 Edit therefore uses its provider default of 1080p; Kling output resolution follows the provider's edit pipeline.

## Required inputs

- `model: "fal"`, `mode: "edit"`, and an explicit edit-only `falModel` from the table.
- `prompt`: describe only the requested change. For Kling, refer to the source as `@Video1` and reference images as `@Image1`, `@Image2`...
- Exactly one source: `sourceAssetId` (project video asset id/unique prefix) OR `sourceClipId` (timeline video clip id/name).
- Optional `refImages`: project image asset refs for the edit (`refImages` is reused from generation mode; limits above).
- Optional `keepAudio`: `true` preserves the source audio; `false` lets the model regenerate or decide.

```ts
submit_video({
  model: "fal",
  mode: "edit",
  falModel: "kling-o3-edit-standard",
  prompt: "Change the jacket in @Video1 to a red leather jacket; keep the camera and motion.",
  sourceClipId: "clip-123",
  sourceStartSeconds: 1.5,
  sourceDurationSeconds: 4,
  keepAudio: true,
  name: "Red leather jacket take",
});
```

## Source range semantics

- All range fields use the **source media clock**, not timeline position.
- A clip with no range defaults to its visible source window, played at normal speed. An asset with no range defaults to the whole asset.
- `sourceStartSeconds` defaults to 0. Use `sourceEndSeconds` OR `sourceDurationSeconds` (not both).
- If the selected range is longer than the model maximum, it is shortened to the maximum and the submission response reports `edit.clamped: true` plus the resolved `sourceStartSeconds`/`sourceEndSeconds`.
- A range ending outside the source asset, an empty range, or a range shorter than the model minimum fails clearly before submission. Do not pad a too-short source with a longer range guess.
- Edit mode does not accept `durationSeconds`, `ratio`, `resolution`, `firstFrame`, `lastFrame`, `refVideos`, or `refAudios`. Output framing follows the source; use generation mode for those controls.

## Non-destructive result and replacement

The result is saved as a **new media-pool asset** and returned as a candidate take. The source asset and the timeline clip stay unchanged. The new asset records its provenance in `props.openchatcutDerivedFrom` (`kind: "video-edit"`, model, endpoint, prompt, source asset/clip, source range). `read_project` exposes it as `derivedFrom`.

1. Submit and keep the returned `jobId`.
2. Wait with `track_progress({ action: "wait", target: "generation", jobIds: "<jobId>" })`; the terminal report includes the new `assetId`.
3. Review the candidate take before touching the timeline.
4. Replace the original clip only when the user wants it:

```ts
edit_item({
  updates: [{ type: "video", itemId: "clip-123", assetId: "<outputAssetId>" }],
});
```

To place it as an additional clip instead, use `edit_item({ adds: [{ type: "video", assetId: "<outputAssetId>", track: "V1", fromFrame: 0 }] })` after checking the target track and timing. No automatic timeline replacement is performed by `submit_video`.
