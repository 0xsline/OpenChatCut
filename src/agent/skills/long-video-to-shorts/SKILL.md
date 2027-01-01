---
name: long-video-to-shorts
description: Cut self-contained excerpts from a single recording, keeping each speaker's meaning and the timing of the original footage.
---

# Find a complete moment

Read the active project and locate the requested source by asset ID. Note the frame rate, aspect ratio, language, requested length and number of cuts. When there are several recordings for the same event, identify the master track before choosing ranges.

## Make a paper edit

1. Use read_transcript for the speaker track. If there is no transcript, use transcribe_track when available and permitted, or inspect the asset by time. Never manufacture quotes from a description.
2. Search for the outcome first. Work backward to the shortest setup that explains it. Record the exact source interval, opening words, payoff and anything important immediately outside the interval.
3. Compare candidates using [the selection worksheet](references/short-form-selection.md). A denial, a unit or the question that gives an answer its meaning stays attached to its answer.

## Assemble

For a request for suggestions, present a ranked shortlist with source timecodes and stop there. For an edit, preserve the master and use a separate timeline for each deliverable. Prefer complete speech. Cut repetitions at breaths and keep the ambience across each join. If the user requests a tall crop, sample the speaker at the beginning, middle and end before applying auto_reframe. Protect any diagram the speaker points to.

Read back the edited timeline. Inspect both sides of every splice with view_timeline_frames. Match captions to the edited audio, including the last syllable, and verify the actual duration. Return each timeline name, the selected source ranges and any unresolved audio or crop issue.
