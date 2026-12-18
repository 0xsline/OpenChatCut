# ImagineArt (`imagineart`)

Text-to-video via partner Seedance models on ImagineArt. The concrete model
comes from Settings (`IMAGINEART_VIDEO_MODEL`): `seedance-2.0` (default),
`seedance-2.0-fast`, or `seedance-2.5`. Call this model only when
capabilities name ImagineArt. The same `IMAGINE_API_KEY` also covers
ImagineArt image generation.

## Wired capabilities

- **Text only.** No first/last frame, reference images, videos, or audios,
  and no multi-shot, seed, camera, or watermark controls.
- **Prompt**: at most 2000 characters.
- **Duration**: 4–15 seconds (default 5). Per-model limits are enforced by
  the API before a task is created.
- **Ratio**: `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, or `adaptive`.
- **Resolution**: `480p`, `720p`, or `1080p`, per model. Omit to use the
  model default.
- **Audio**: no `generateAudio` toggle. The Seedance models on ImagineArt
  declare no such input, so the option is rejected rather than ignored.

A submitted job is polled to completion, and resuming a stored job polls the
same generation instead of submitting another paid task.

## Prompt guidance

Describe the subject, motion, and camera in one continuous shot. Name the
soundtrack explicitly in the prompt when one is wanted.
