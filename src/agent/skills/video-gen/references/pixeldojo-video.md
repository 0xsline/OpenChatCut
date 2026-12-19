# PixelDojo (pixeldojo-video)

Text or one first frame, 1–20 seconds at 720p or 1080p. Use `firstFrame` for animation. Omit it for text-to-video. Provide `durationSeconds`, `resolution` and `ratio`. Last frames, reference arrays and clip edits are unsupported.

Use a prompt and one of 16:9, 9:16, 1:1, 4:3, 3:4, 3:2 or 2:3. References must be PNG, JPEG or WebP files up to 50 MB each. The server uploads selected images to PixelDojo. Generation costs credits. Configure `PIXELDOJO_API_KEY` in Settings. Never include credentials in tool arguments.
