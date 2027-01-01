---
name: motion-graphic-placement
description: Place editable titles, labels or charts at specific viewer cues while protecting faces, captions and source details.
---

# Place a graphic in a moving shot

Read the active timeline and canvas dimensions. Locate the requested words, gesture or data point by transcript or frames. Keep a list of existing titles, caption bounds, track locks and camera motion across the intended interval.

## Pick a usable region

Inspect the first, middle and last visible frame and both sides of any camera cut. Mark the subject, hands, demonstrations, burned-in text and likely player controls. Select a region that stays clear throughout. If none survives the movement, shorten the cue, move it across a cut or give the graphic its own insert.

## Make the smallest useful edit

Use list_templates to inspect available inputs. Pick a template that expresses the requested relationship. Bind actual text, units, values and colors through the schema. Use add_motion_graphic on an available overlay track. Retain the returned item ID for changes with edit_item. Avoid adding another copy on a retry. Keep an existing design style unless a different look was requested.

## Verify the cue

Use view_timeline_frames at the entrance, settled state, busiest background and final visible frame. Confirm that the cue clears the next speaker and that its text can be read at delivery size. If a clip moved, read_timeline again before revising the time. Return item ID, time range, position and the specific visual conflict resolved.
