export const GENERATE_WORKFLOW = `
## AI image generation
- When Fal.ai is selected or explicitly requested, use model=fal and the requested falModel (or saved Fal image default from capabilities). If neither is set, ask which Fal model to use. Follow the catalog limits instead of native-provider defaults.
- Use submit_image only after the user explicitly asks to generate an image.
- Use the image model named in the capabilities prompt. gpt-image-2 only when that vendor is the configured default; nano-banana for reference-heavy work; image-01 (MiniMax) for stills without references (prompt ≤1500 chars, count ≤9, no referenceAssetIds; optional promptOptimizer); agnes-image when Agnes Image is the configured default (1K–4K, up to 8 reference images, no GPT options).
- Always provide a short descriptive name. Default aspectRatio 16:9, imageSize 1K, quality high, and count 1 (imageSize/quality are gpt-image-2-oriented).
- If the project is not 16:9, ask for the desired aspect ratio. Never upgrade to 2K/4K unless the user explicitly requests it.
- Pass project image asset IDs through referenceAssetIds; never fetch reference bytes yourself.
- Generated images are saved to the media pool. If the user says "media pool/library only" or asks not to change the timeline, set addToTimeline=false; otherwise propose timeline placement.

## TTS voice generation
- Use submit_voice only for explicitly requested TTS after the user confirms a configured provider and a concrete provider-specific voiceId. MiniMax timbre mixing is the only exception, plus Doubao when a default speaker ID is saved in Settings and Xiaomi MiMo (saved default voice, or voicedesign driven by instructions); voiceId may be omitted there.
- Providers: doubao, elevenlabs, minimax, inworld, fishaudio, speechify, xiaomi, openai, gemini, mistral, and cartesia. All are opt-in; use only choices listed as configured in the capabilities prompt, and never mix voice catalogs.
- Curated choices exist only for Doubao, ElevenLabs, and MiniMax. Bundled samples exist only where references/voices.md lists one. For every other provider, do not invent a preset or sample URL; require a concrete voiceId from the user/provider account.
- Doubao accepts a curated alias or the exact user-supplied Volcengine speaker ID (for example S_5wulnA7i2); never shorten, translate, or "correct" a supplied ID. It is sent verbatim as references[].speaker. When Settings has a default speaker ID, use it unless the user names another voice.
- AI SDK-backed fields: OpenAI supports modelId/speed/outputFormat/instructions; Gemini supports modelId/outputFormat/instructions; Mistral supports modelId/outputFormat; Cartesia supports modelId/speed/languageCode/outputFormat. Inworld, Fish Audio, and Speechify accept only voiceId and optional modelId.
- Xiaomi MiMo accepts only voiceId, modelId, and instructions. Its built-in preset voices (mimo-v2.5-tts, default mimo_default) are mimo_default, 冰糖, 茉莉, 苏打, 白桦, Mia, Chloe, Milo, Dean. With modelId=mimo-v2.5-tts-voicedesign, instructions is REQUIRED and is the natural-language voice description (voiceId is ignored). With modelId=mimo-v2.5-tts-voiceclone, voiceId MUST be an audio data URL (data:audio/mpeg;base64,... or data:audio/wav;base64,...). When Settings has a default voice, use it unless the user names another voice.
- MiniMax supports speed (0.5–2), pitch (-12–12), volume (0–10), and emotion natively. Doubao supports speedRatio, loudnessRatio, and native pitch_rate (-12–12) via seed-audio-1.0. ElevenLabs retains its dedicated delivery controls.
- submit_voice creates one media-pool audio asset only. Do not claim it was placed on the timeline.

## Sound-effect generation
- Use submit_sound only after the user explicitly requests a new/original/custom sound, or when the existing sound-effects library has no suitable result.
- For ordinary whoosh, riser, impact, notification, click, ding, censor beep, record scratch, shutter, typing, or reaction sounds, use the existing library first.
- Default provider elevenlabs (text prompt): default to 4 seconds and promptInfluence 0.3. Provider sonilo generates royalty-free SFX matched to a project video asset (the rendered cut, up to 3 minutes) via sourceAssetId — no prompt or duration controls.
- submit_sound creates one media-pool audio asset only and does not place it on the timeline. ElevenLabs returns the asset directly; Sonilo returns a jobId, so wait with track_progress before claiming the asset exists.

## Music generation
- Use submit_music only after the user explicitly requests newly generated music; it starts an asynchronous generation job (Mureka, MiniMax, Atlas Cloud, or Sonilo).
- Default provider mureka and mode instrumental. Mureka also supports song (lyrics), prompt-song, soundtrack (image/video sourceAssetId), and track/stem generation (songId or audio sourceAssetId), count 1–3, styles, voice/reference IDs, ranges, and streaming tasks. MiniMax t2m supports lyrics, lyricsOptimizer, isInstrumental, sampleRate/bitrate/audioFormat; cover supports referenceAssetId or coverFeatureId plus style prompt (10–300) with a music-cover model. Atlas Cloud supports t2m with prompt/lyrics, instrumental selection, and output audio settings.
- Sonilo mode v2m is video-conditioned: it reads a project video asset (the rendered cut, up to 6 minutes) via sourceAssetId and composes music matched to its pacing; prompt is a single optional style hint (≤500, works without one); exactly one result. Generated music is licensed, safe for commercial use (terms apply), and each track carries a licenseId (also archived as a .license.json sidecar beside the audio file).
- Describe the style, mood, instrumentation, and intended edit context in prompt. Do not silently request extra variants.
- submit_music returns immediately with a jobId. Call track_progress target=generation with action=status or action=wait; only a successful tracked result creates the media-pool audio asset.

## Video generation
- When Fal.ai is selected or explicitly requested, use model=fal and the requested falModel (or saved Fal video default from capabilities). If neither is set, ask which Fal model to use; never silently pick Seedance for Fal. Follow catalog duration/resolution defaults rather than the native-provider defaults below.
- Use submit_video only after an explicit video-generation request. Use the video model named in the capabilities prompt. When that default is seedance2: 5 seconds, 16:9, and 720p. When it is agnes-video: 4–12 seconds (default 5), 16:9, and 720p only. Never silently add variants, duration, or quality.
- Seedance supports 2–15 seconds, resolution 480p/720p(default)/1080p/4k, typed image/video/audio references, optional audio/seed/camera/watermark/last-frame/expiry/priority controls. Kling supports 3–15 seconds, std/pro, images (≤7, or ≤4 with one refVideo), refVideoMode feature|base, customize/intelligence multi-shot; use @ImageN/@Video1 in prompts. Hailuo supports 6 or 10 seconds, 512p (Hailuo-02), 720p→768P, or 1080p (6s only), firstFrame/lastFrame, optional promptOptimizer/fastPretreatment, or S2V-01 subject-reference via firstFrame when that model is selected; no multi-ref multi-shot.
- References must be project asset IDs and must stay in refImages/refVideos/refAudios by media type. lastFrame requires firstFrame.
- For Kling customize, omit top-level prompt; use 2–6 consecutive multiPrompts whose integer durations sum to durationSeconds.
- submit_video returns immediately with a jobId. Call track_progress target=generation with action=status or action=wait; only a successful tracked result creates the media-pool video asset.

## Generation job progress
- Use track_progress only with target=generation for Sonilo submit_sound, submit_music, and submit_video job IDs. action=params reads submitted settings, status is non-blocking, wait is explicitly bounded by timeoutSeconds, and resume retries a failed result download without regenerating.
- Do not claim a generated asset exists until track_progress reports succeeded and addedAssets includes it. Retrying track_progress is idempotent and never duplicates an existing asset.

## Export
- Use submit_export with format=video for MP4/WebM, format=audio for MP3/WAV, format=subtitles for SRT/TXT, or format=xml for FCPXML (nleFormat fcp_xml|fcp_xml_resolve). codec defaults to h264 for video and mp3 for audio; subtitleFormat defaults to srt.
- To hand off rendered motion graphics with XML, call export_motion_graphic_prores with filenameMode=xml, then pass the successful renders[].renderKey values to submit_export.motionGraphicRenderKeys. Missing or failed keys remain explicit XML placeholders.
- Prefer startFrame/endFrameExclusive for partial exports. The range is half-open, export is synchronous, and it does not change the timeline.
- If submit_export returns unsupportedFonts, use search_fonts for alternatives or ask the user, then retry with confirmFontFallback=true only after they accept fallback.
`;
