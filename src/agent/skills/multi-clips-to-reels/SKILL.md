---
name: multi-clips-to-reels
description: Combine footage from several sources into a short sequence with motivated cuts, legible framing and a continuous sound bed.
---

# Build one sequence from several takes

Start with read_project and read_timeline. Group the available assets by event and subject. Identify the promised end result in one sentence. Write a practical target duration and canvas size from the brief or the active project.

## Make a source map

Inspect representative frames with view_asset_frames. Tag every usable range with its source ID, entry motion, exit motion, focal position and sound. Keep separate views of the same action together. Remove accidental duplicates and exclude corrupted handles. Compare alternatives with [the continuity sheet](references/short-form-selection.md).

## Set the rhythm

Choose a clear end image, then a first shot that raises a question about it. Lay a continuous spoken or natural audio track underneath. If the user has supplied music, inspect its phrasing with detect_beats where available. Mark only the beats that signal an actual change. Let a gesture finish across a beat when that reads better.

## Cut and check

Assemble on the requested timeline or a new sequence when protecting an existing cut. Alternate scale when the camera position barely changes. Use a detail insert to cover a real time jump. Keep names and subtitles inside the platform safe area. Avoid applying a global crop to mixed aspect ratios.

Verify frame continuity, missing media and audio overlaps with the timeline tools. Check the last frame and listen through joins if playback is available. Give the user the running time and a short edit map. Keep alternative takes accessible.
