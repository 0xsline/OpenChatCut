# Cut review report template

Return one Markdown report with these sections. Omit a section when it has no entries.

## Verdict

One line: `pass`, `pass with fixes`, or `needs work`, plus the time-anchored reason.

## Blockers

| # | At (timeline) | Evidence | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | 00:12.40 (frame 372) | frame at 12.4s; cut at 12.6s | ... | ... |

## Warnings

| # | At (timeline) | Evidence | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | 00:31.00 | audio 31–36s; transcript words 120–134 | ... | ... |

## Optional polish

- Short items with anchors.

## Not verified

List dimensions that were skipped and why (for example: model has no audio input; no completed export to QA).

## Evidence notes

- Visual rounds: list the calls made (`fps`, ranges, layout) so the reader can reproduce them.
- Audio ranges: list `fromSeconds–toSeconds` ranges actually heard.
- Technical QA: paste the `verify_export` summary (errors / warnings counts) or say none.
