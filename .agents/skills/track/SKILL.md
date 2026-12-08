---
name: track
description: >
  Tracker-agnostic operating standard for issues, projects, status updates, transcript
  intake, and time tracking (rule: 1 agent = 1 count across parallel agents). Enforces
  clickable tracker links on every issue mention, a Project column on every issue table,
  multi-project reads across tracker_projects, draft-first bulk/transcript mutations,
  strict adapter-tracker locking, and accurate issue-state transitions. Reads
  project-adapter.md then references/{linear,jira,github-issues,gitlab-issues,custom-mcp}.md.
license: MIT
---

# track — issues, updates & time tracking

The neutral standard lives here; **platform commands live in `references/`.** First read
`project-adapter.md` for `tracker`, `tracker_projects`, `issue_id_prefix`,
`human_reviewer`, and `time_tracking`. Then read the matching reference:
- `references/linear.md`
- `references/jira.md`
- `references/github-issues.md`
- `references/gitlab-issues.md`
- `references/custom-mcp.md`

**Strict tracker lock:** call **only** the tracker configured in `project-adapter.md`.
Never query or mutate a different tracker MCP that happens to be connected in the harness.
Read **every** project in `tracker_projects`, never just the first one.

**If `tracker: none`:** skip tracker steps; track work via **`vcs`** PRs and a light
in-repo checklist (`TODO.md`), and use `HANDOFF.md` via **`handoff`**.

---

## 1. Object model

| Object | What it is | One-line test |
|---|---|---|
| **Issue** | One executable job with a single owner. | "One owner can finish this and verify it." |
| **Project** | Multi-issue coordination toward an outcome. | "Needs several issues over time." |
| **Status update** | Point-in-time health report + next-session handoff pointer. | "Telling stakeholders what shipped and what's next." |
| **Document** | Durable reusable specs/standards/decisions. | "Still true next month, across issues." |

Keep execution and reporting separate — except that in tracker-backed repos without
`HANDOFF.md`, the **Project Update** also carries the **next session's first move** so
**`orient`** can pick up cleanly (see **`handoff`**).

---

## 2. Issue quality & formatting rules

- **Clickable links everywhere:** EVERY time you mention an issue ID in chat, tables, PRs,
  or updates, make it a **clickable tracker URL** (`[ABC-123](https://...)`).
- **Project column mandatory:** every issue table includes a **Project** column.
- **Title = Action + object/context** (imperative verb, one job per issue — split `"and"`).
- **Observable acceptance criteria:** verifiable by looking, running, or querying — never
  vague prose (`"works properly"`).
- **Due dates in human working time:** always estimate timelines/due dates in realistic
  human working time — never pace or quote human schedules at agent speed.

### Neutral issue template
```markdown
## Task overview
<one sentence: action + object, why it exists>

## Context & links
- <repo paths, designs, prior issues, docs>

## Dependencies
- Starts-after: <issue/id or "none"> · Blocks: <issue/id or "none"> · Hands-off-to: <owner/reviewer>

## Acceptance criteria
- [ ] <observable criterion 1>
- [ ] <observable criterion 2>

## Blockers
- <open questions / missing inputs, or "none">
```

---

## 3. Draft-first transcript & backlog intake

Never mutate >3 issues or turn meeting transcripts into live tracker issues without human
confirmation:
1. Parse the transcript / notes and **dedupe** against existing open issues across all
   `tracker_projects`.
2. Draft **one structured table** (Project, Title, Priority/Owner, Acceptance Criteria,
   plus a flag on sensitive rows like pay, budgets, contracts, or personnel).
3. Ask open questions via the **structured question tool** (`review` draft-first rule).
4. Create/update issues only after explicit confirmation, returning clickable links.

---

## 4. Time tracking (when `time_tracking: true`)

Treat time tracking as a standing operational step, never an afterthought:

- **Counting rule: `1 agent = 1 count`.** Measure elapsed wall-clock time **per active
  agent**. Parallel agents multiply: e.g., **3 parallel agents** working for 20 minutes
  each = **3 × 20 min = 60 min total** (20 min logged to each agent's issue, or summed
  across the wave).
- **Start at wave/issue start:** start the tracker timer (or record exact start timestamp
  for parallel issues) when work begins — not after the human asks `"timetracked?"`.
- **Log & split at wrap:** when moving issues to In Review or Done, log each issue's
  agent time cleanly. For planning/grooming sessions with no single code issue, log
  against the designated ops/planning issue (or state explicitly if none exists).
- **Verify the time report directly:** read back logged hours from the tracker before
  wrapping rather than trusting memory. If any entry had to be reconstructed from git/run
  timestamps, disclose that it is inferred.

---

## 5. Project updates (management signals, not diaries)

Lead with status (`On-track | At-risk | Off-track`), quantify outcomes, never soften risk
language, link every shipped issue/PR, and name **the exact first move for the next
session**. Post at wave releases and session end.

### Neutral status-update template
```markdown
**Status:** On-track | At-risk | Off-track
**Shipped:** <bullet list with clickable issue/PR/commit links>
**In Review / Risks:** <open human checks or concrete blockers, unsoftened>
**Next session first move:** <single concrete action>
```

---

## 6. Issue-state ownership

Keep the tracker reflecting reality at all times:
- **In Progress** when work starts.
- **In Review + @mention `human_reviewer`** when implemented and gated but pending human
  sign-off (visual QA, deploy check, judgment call). Human moves In Review → Done.
- **Done** only when acceptance criteria are 100% objectively verified and no human-only
  checks remain.
- **Blocked** with the blocker named plainly.

Use AI honestly: never invent status or unobservable criteria; write `"unknown"` and name
who knows.
