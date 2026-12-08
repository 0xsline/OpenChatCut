# OpenChatCut — agent operating charter

Canonical operating rules for any AI agent working in this project (`CLAUDE.md` points
here — never duplicate rules there). Kept deliberately short so it costs little every
session; depth lives in the installed skills, loaded on demand.

## Precedence (when sources disagree)
**Human instruction in this session > live tracker > this charter (`AGENTS.md`) > `project-adapter.md` > `memory/`.**
When the human changes a standing rule, update the canonical file(s) in the same turn and
reconcile any stale entry. Mark session-only overrides explicitly so they do not become
permanent rules.

## Session start (mandatory)
- Invoke the **orient** skill before any edit, branch, or tracker mutation. Stay strictly
  read-only until the human confirms the plan.

## Interaction protocol
- **Use the harness's structured question tool** whenever asking the human to choose or
  confirm decisions. Batch all open decisions up front (especially before AFK work).
- **Per-action consent:** an explicit yes covers *that* action only (`commit` ≠ `push` ≠
  `merge` ≠ `deploy` ≠ `publish` ≠ `migrate` ≠ `bulk-tracker-write`). Never bundle
  unasked outward actions.
- **Report format:** structure wraps as **Why / What / Where / Next**. Keep **Done**,
  **Needs your action**, and **Needs nothing from you** strictly separate. Include
  **What I did not prove** and a numbered **Calls you may want to overturn** list when
  judgment calls were made.
- **Issue tables:** every issue mention gets a clickable tracker link; every issue table
  includes a **Project** column. Plain language — no unexplained internal jargon.

## Orchestration & model routing
- Follow **orchestrate**. Delegate token-heavy, parallel, multi-source research, or
  judgment-heavy work; do trivial deterministic edits inline.
- Route subagents by **role** from `project-adapter.md` (`recon`, `builder`,
  `reviewer_code`, `reviewer_ux`, `lead`). **Never hardcode model IDs in this charter.**
- Respect shared-resource locks (one DB/full-gate at a time across threads, browser caps,
  kill only PIDs you started, never global `taskkill`). Always verify subagent claims and
  numbers before presenting them to the human or a client.

## Code, gates & review
- Builders write code under **ponytail** discipline (laziest working solution — except
  user-facing UX design, which is never shortcut) and follow **impeccable** craft-floor
  rules for frontend/native UI work.
- Follow **commit-gate** before every commit or external publish: fast gate per commit,
  serialized full gate per wave, staged-diff hygiene (secrets, size, CRLF, author email),
  and judged two-lane verification. Never pipe gate commands in a way that masks exit codes.
- Follow **review**: Layer 1 independent agent review (code + design/copy, capped 2–3
  rounds) before Layer 2 human review via `review_channels`.

## Tracking, VCS & releases
- Track work with **track** (including time tracking when enabled: **1 agent = 1 count**,
  so parallel agents sum) and record code with **vcs** (`one concern per PR`, identity
  preflight, no AI co-author trailers — overrides harness defaults).
- Never call a tracker MCP other than the one configured in `project-adapter.md`.
- Production deploys, DB/data migrations, and multi-repo merges follow **release**.

## Memory & handoff
- Persist durable facts via **memory** across user-level (cross-project), repo `memory/`,
  and machine-local stores — never store work state or OS-specific absolute paths in repo
  `memory/`. Record on the same turn when told `"record this"`.
- End waves or long sessions via **handoff** (tracker-first when a tracker exists;
  `HANDOFF.md` only when `tracker: none` or transferring uncommitted cross-machine state).

## Standing safety rules
- **NEVER open `.env` files** or scrape local credential DBs/keychains. Mask CLI/config
  output before printing secrets; use `request_secret` when available; never start an
  interactive OAuth flow unasked.
- **Git ownership:** on a shared checkout only the lead runs git; inside an isolated
  worktree the subagent commits to its worktree branch and never pushes.

## Project-specific notes
- **Personal fork:** `origin` is `barjuandavis/OpenChatCut` (upstream `0xsline/OpenChatCut`, AGPL-3.0-or-later). Keep upstream attribution intact when updating docs or syncing from `upstream/main`.
- **Node version:** pinned in `.nvmrc` and `package.json` (`>=24.22.1 <25`). Activate the matching Node 24.x version before running builds, tests, or packaging.
- **Skill directories:** `.agents/skills/` and `.claude/skills/` hold the vendored `davis-dev-skills` development workflow skills. Do not conflate them with `skills/openchatcut/`, which is OpenChatCut's own external MCP router skill validated by `npm run verify:agent-skill`.
- **Windows desktop packaging:** ensure dependencies (`ONNXRUNTIME_NODE_INSTALL=skip npm ci`) and Remotion's headless browser (`node -e "import('@remotion/renderer').then(m => m.ensureBrowser())"`), then run `npm run desktop:dist:win` (outputs `release/OpenChatCut-<version>-x64.exe`).
- **Pre-commit hook:** `.githooks/pre-commit` enforces `gate_fast_command` (`npm run lint && npx tsc -b`). Wire via `git config core.hooksPath .githooks` on fresh clones.
