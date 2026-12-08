---
name: review
description: >
  Two-layer review standard: Layer 1 pre-human independent agent review (read-only code
  reviewer + design/accessibility and two-way UX copy reviewers, bounded 2-3 rounds) and
  Layer 2 human sign-off (tracker-in-review, pr-review / deploy-preview / CMS staging,
  and interactive-checkpoint with strict per-action consent). Use before presenting
  finished work, before any outward action (push, merge, deploy, publish, migrate, bulk
  tracker write, account switch), and whenever reporting outcomes or executing delegated
  merges.
license: MIT
---

# review — two-layer review & per-action consent

The agent's job ends at **implemented + gated + agent-reviewed**, not at "done". A human
owns final sign-off and every outward action. **Never self-sign-off work a human must
approve, and never treat approval for one action as approval for another.**

Read `project-adapter.md` first for `review_channels`, `human_reviewer`,
`outward_actions_need_yes`, `roles`, `tracker`, and `vcs`.

---

## Layer 1 — Pre-human independent agent review (before human eyes)

Green unit tests prove shape, not correctness. Before surfacing non-trivial work to the
human (or before pushing a wave), run **independent, read-only subagent review** on the
raw diff and spec — never feeding the builder's self-justification into the reviewer:

1. **Code / security / guard review (`roles.reviewer_code`):** checks logic bugs, race
   conditions, auth/permission boundaries, regressions, data-loss hazards, and spec drift.
2. **Design & UX copy review (`roles.reviewer_ux`, for user-facing changes):**
   - Visual/layout/accessibility critique using **`impeccable`** (`critique` / `audit`
     rubrics and craft-floor checks: contrast across every shipped surface/theme, empty
     states, media crop & overflow, keyboard/focus, anti-slop bans, inner-page parity, and
     native platform conformance when applicable). Read any **pinned visual references**
     first so review never reverts human-approved reference DNA. **Always trigger
     `impeccable` `audit` after framework migrations or HTML-prototype-to-code ports.**
   - **Two-way copy & prop check** (apply **`impeccable`** `clarify` principles): new
     wording is PRESENT *and* old/banned wording (including project-locked punctuation or
     typography bans) is ABSENT across every touched surface, and real-world props
     (partner marks, community channels, handles, links) are verified rather than invented.
3. **Non-code deliverables** (client decks, spreadsheets, SoWs): run a read-only critique
   checking arithmetic, primary-source grounding, internal-note leakage, and format fit.

**Bounds & calibration:**
- **Cap at 2–3 review rounds.** After **2 rejections**, escalate the builder tier per
  **`orchestrate`**; on round 3, the reviewer fixes remaining small issues directly.
- **Scale to artifact class:** full multi-lens review for production code, migrations,
  and client deliverables; lightweight single-pass check (or skip) for throwaway local
  prototypes.

---

## Layer 2 — Human review & strict per-action consent

### Per-action consent (hard rule)
Every item in `outward_actions_need_yes` requires an **explicit yes for that specific
action**. Never bundle unasked actions:

- `"commit"` ≠ `"push"` ≠ `"merge"` ≠ `"deploy"` ≠ `"publish"` ≠ `"migrate"`.
- **Checkpoints required BEFORE:**
  - committing to or pushing `default_branch` / any shared remote;
  - publishing (deploy, CDN/package release, CMS live publish, public Artifact/link);
  - merging PRs;
  - running hosted DB/data migrations or destructive deletes/history rewrites;
  - **bulk tracker mutations** (>3 issues, or status/cycle rewrites — **draft first**);
  - switching to or acting on a **different account or cloud org**;
  - any ambiguous or high-stakes departure from spec.
- **Auto-invalidation:** if a new anomaly appears after an upfront approval (failed check,
  missing test/CDN step, unexpected diff), **prior approval is invalidated** — stop and
  re-confirm.
- **Proceed without a checkpoint** for reversible, in-scope local work (feature-branch
  edits, local commits behind a gate, read-only recon).

### Draft-first rule (planning, grooming & client copy)
For backlog grooming, transcript-to-issues intake, bulk tracker updates, or client-facing
copy: present **one structured table or draft first** and write external systems **only
after explicit confirmation**.

### Use the structured question tool
Whenever asking the human to decide or approve, use the harness's structured question
tool (batched cleanly up front, especially before AFK work) instead of burying questions
in prose.

---

## What to surface (standardized wrap report)

Give the human a decision, not a diff dump. Use plain language and this structure:

1. **Why / What / Where / Next:**
   - **Why:** goal/trigger in 1 line.
   - **What:** concrete outcome + clickable issue/PR/deploy links (with a **Project**
     column in any issue table).
   - **Where:** branch, PR, preview URL, or CMS staging release.
   - **Next:** clear next step.
2. **Strict action split:** separate **Done**, **Needs your action**, and **Needs nothing
   from you** so the human knows immediately whether they are blocking anything.
3. **What I did not prove:** honest list of checks not run or requiring human eyes (e.g.
   visual dark/light check, flaky test name, untested money/live action).
4. **Calls you may want to overturn:** numbered list of judgment calls or minor spec
   deviations you made so the human can say `"overturn #2"` effortlessly.

---

## The three human review channels

Pick the highest-priority enabled channel in `review_channels` (combine when both apply):

1. **`tracker-in-review`** (*needs a tracker*): move issue to In Review and @mention
   `human_reviewer` via **`track`**. The human moves In Review → Done.
2. **`pr-review`** (*needs forge, deploy preview, or CMS staging*): open a PR via
   **`vcs`** (or point directly to the deploy preview / CMS migration release when the
   deliverable is UI or content — review on the surface the human actually judges). Never
   self-approve or self-merge.
3. **`interactive-checkpoint`** (*always available*): pause in-session with the structured
   question tool and wait for explicit per-action authorization.

---

## Delegated merges & human QA escape hatch

- **Delegated merges (`"merge accordingly"` / `"migrate and merge"`):** authorizes **only**
  this session's scoped PRs (never unrelated or Dependabot PRs). Verify CI is green, run
  migrations before merge via **`release`**, and merge stacked PRs bottom-up.
- **Human QA escape hatch:** if the human explicitly says `"I've QA'd it"` / `"no need
  for QA"`, stop machine QA immediately and record `"human-verified"` in the wrap.
- If review surfaces requested changes, loop back through **`commit-gate`** before
  re-surfacing.
