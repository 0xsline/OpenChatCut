# ImagineArt (`imagineart`)

Text-to-image via ImagineArt. The concrete model comes from Settings
(`IMAGINEART_IMAGE_MODEL`): `imagineart-2.0` (default), `imagineart-1.5-pro`,
or `imagineart-1.5`. Call this model only when capabilities name ImagineArt.
The same `IMAGINE_API_KEY` also covers ImagineArt video.

## Wired capabilities

- **Text only.** No reference images, mask, background, moderation, fidelity,
  output format, seed, quality, `imageSize`, or custom `width`/`height`.
- **Prompt**: at most 2000 characters.
- **Count**: 1–4. Each output is a separate paid generation.
- **Aspect ratio**: `imagineart-2.0` takes `1:1`, `9:16`, `16:9`, `4:3`,
  `3:4`, `2:3`, `3:2`, `21:9`, `4:5`, `5:4`. The 1.5 models take `1:1`,
  `9:16`, `16:9`, `4:3`, `3:4`, `1:3`, `3:1`, `2:3`, `3:2`; unsupported
  ratios fail locally before submission.

## Prompt guidance

Name the subject, scene, style, and lighting in one clear description.
ImagineArt 2.0 handles in-image text well, so quote exact wording when the
image needs readable text.
