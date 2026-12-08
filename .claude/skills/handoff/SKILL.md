---
name: handoff
description: >
  Wave-boundary and session-end handoff ritual so work survives across sessions or
  machines without stale state. Uses a tracker-first handoff when a tracker exists
  (issue states, time logs, Project Update naming the next move, clean git, optional
  successor thread launch) and reserves HANDOFF.md for tracker: none repos or
  uncommitted cross-machine transfers. Never writes HANDOFF.md on a feature branch.
  Trigger at natural wave boundaries, after a production release, when reasoning degrades,
  or whenever the human says "handoff", "wrap up", or "out of budget".
license: MIT
---

# handoff — clean session transitions

A session ends cleanly when the next session can pick up cold without guessing. Read
`project-adapter.md` first for `tracker`, `time_tracking`, `default_branch`, and
`companion_repos`.

## 1. When to trigger (and `/compact` vs fresh session)

Do not rely on an unmeasurable context percentage. Trigger a handoff at:
- **Wave / milestone boundaries** — after a wave PR merges, a release ships, or a major
  phase closes.
- **Natural session end** — requested work is done, human is stepping away, or work moves
  to another machine.
- **Context pressure / degradation** — very long sessions, repeated subagent rounds, or
  when the human calls `"out of budget"`.

**When `/compact` is fine vs fresh session:**
- **`/compact`** is fine mid-wave when you have active in-flight context on one task and
  the human wants to finish the wave in the same thread.
- **Fresh session** is strictly better between waves, after a release, or whenever
  switching problem domains.

## 2. Choose the right handoff channel

### A. Tracker-first handoff (default whenever `tracker != none`)
When a real tracker exists, **the tracker + git IS the handoff** — do not commit a
duplicate `HANDOFF.md` that rots and conflicts across parallel threads:
1. **Front-load durable writes:** persist new lessons via **`memory`**.
2. **Update the tracker via `track`:** move every touched issue to its true state (In
   Review / Done / Blocked), log final hours (`1 agent = 1 count` if `time_tracking: true`),
   and post a **Project Update** naming what shipped and **the exact first move for the
   next session**.
3. **Clean git state:** confirm clean trees (or explicitly list uncommitted files and
   why), confirm no zombie servers or running subagents are left behind.
4. **Close out:** tell the human to start a fresh session and run **`orient`** — or, if
   the human asked for a successor thread, launch one directly (see §3).

### B. `HANDOFF.md` (when `tracker: none` or moving uncommitted cross-machine work)
1. **Never commit `HANDOFF.md` onto a feature branch.** Feature-branch handoffs get
   trapped on unmerged/closed PRs and leave `default_branch` blind. Commit `HANDOFF.md`
   only on `default_branch` (with human consent) or hand it across as a pasted brief.
2. Overwrite all sections cleanly (git keeps history; the file is never append-only).
3. Commit through **`commit-gate`** + **`vcs`** once redacted.

## 3. Successor thread launch (first-class handoff option)

When the harness supports launching a new top-level thread (e.g. `t3_thread_launch`) and
the human asks to spin up the next session directly, pass a **self-contained brief**
containing every required item in §4 and instruct the new thread to start with
**`orient`**.

## 4. Required handoff contents (all channels)

Whether written into a Project Update, `HANDOFF.md`, or a successor-thread brief, include:
- **Uncommitted files** (or explicit `"working tree clean"` across primary + companion repos).
- **Pending migrations or deploys** (exact files/targets, or `"none"`).
- **Subagents or background tasks still running** (or `"none"`).
- **Active rules in effect** (temporary model/effort overrides, browser/concurrency caps,
  active `vcs_account`).
- **Decisions locked ("do not reopen")** so the next session does not re-ask settled calls.
- **Live outward state** with clickable URLs (open PRs, deploy previews, CMS staging
  releases, tracker issues).
- **The single first move** for the next session + any decisions the human owes.
- **Redaction check:** confirm zero secrets, API keys, `.env` values, or PII appear.

## 5. On reading a handoff (in the next session)

Treat any handoff (file or pasted brief) as a **starting note, not ground truth**. During
**`orient`**, verify its claims against live git and live tracker state and flag any
contradiction before acting.

## 6. Subagent variant

A subagent hitting limits never writes `HANDOFF.md` or posts Project Updates. It writes
any in-progress findings to its scratch partial-results file and returns a compact
structured summary (job, finished, current tree state, one blocker) to the lead.
