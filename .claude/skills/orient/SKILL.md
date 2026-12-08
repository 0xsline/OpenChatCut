---
name: orient
description: >
  Mandatory read-only session-start preflight. Run at the start of EVERY session — or when
  the user says "orient", "orientate", "understand this project", "orient from handoff",
  or opens a folder without a task — BEFORE any edit, branch, commit, or tracker mutation.
  Works with or without git, a charter, or a tracker; supports [handoff] and [afk] modes.
  Probes the workspace, loads charter/adapter/memory, syncs primary and companion repos,
  verifies VCS/git/hooks/MCP identity, reads live tracker state across all projects,
  reconciles handoffs and inherited rules, maps capabilities, and outputs one concise
  brief plus one batched question dialog — then STOPS until confirmed (unless afk).
argument-hint: "[handoff] [afk]"
license: MIT
---

# orient — read-only session-start preflight

Every session opens here. **This skill is strictly read-only.** Do not edit files, switch
CLI accounts, mutate `git config`, create branches, touch the tracker, start dev servers,
or run heavy gates until the brief is delivered and confirmed (unless `afk` mode is set).

Orientation answers four questions in order:
1. **What are the rules here?** Charter, adapter, memory, conventions.
2. **What state are the files and work in?** VCS/identity, live tracker, last handoff.
3. **What can I use?** Skills, MCP servers, CLIs, browser, and harness agent tools.
4. **What should happen first?** One concise brief, one batched question call, proposed move.

Probe before assuming — a workspace may have no git, no remote, no tracker, or no charter.
Only run the branches below that the probe finds.

---

## Step 0 — Read the mode

- **`handoff`** (`"from handoff"`, or a prior session asked for a fresh one) → run full
  handoff + inherited-rule reconciliation in Step 2d.
- **`afk`** (argument, or user says they will be away) → ask nothing at the end; take the
  proposed first move and log every decision where the user will see it (tracker or a short
  notes file).
- **Standard** (neither) → output the brief, ask open questions in one batch, then STOP.

If the user's first message already names a problem, orientation still runs in full; the
proposed first move is to probe/reproduce that problem and report findings before editing.

---

## Step 1 — Probe (one read-only shell call)

Run one failure-tolerant shell call (adapt syntax to the OS shell). List what exists first
— do not dump file contents yet:

```sh
pwd; ls -la
for f in AGENTS.md CLAUDE.md README* CONTRIBUTING* project-adapter.md memory/MEMORY.md HANDOFF.md docs; do
  [ -e "$f" ] && echo "HAS $f"
done
for f in package.json pnpm-lock.yaml pyproject.toml requirements.txt go.mod Cargo.toml \
         Gemfile *.sln pom.xml firebase.json vercel.json sanity.config.* docker-compose.*; do
  [ -e "$f" ] && echo "STACK $f"
done
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git remote -v
  git status -sb | head -n 10
  git log -5 --format='%h %an %ar %s'
  echo "git_email=$(git config user.email)"
  echo "hooks_path=$(git config core.hooksPath)"
else
  echo "NO GIT"
fi
command -v gh >/dev/null 2>&1 && gh auth status 2>&1
command -v glab >/dev/null 2>&1 && glab auth status 2>&1
```

Also inspect the session's available tools (including deferred tool search) for tracker,
design, CMS, and deploy MCP servers, plus installed skills matching the stack.

**Multi-provider / T3 Code check:** if `t3-code` tools are present in the harness (note:
they may load late — probe `orchestrator_capabilities` once if unsure), read
`references/t3-code.md` and run its read-only parallel checks.

---

## Step 2 — Walk the decision tree

### 2a. Rules, adapter & memory (in precedence order)

Precedence: **Human now > live tracker > `AGENTS.md` > `project-adapter.md` > `memory/`.**

- **Charter found** (`AGENTS.md`, `CLAUDE.md`, or equivalent): read `AGENTS.md` in full
  (`CLAUDE.md` is a thin pointer) plus files in its read order. If the charter defines a
  session-start ritual, run it; this skill fills any gaps it leaves.
- **Adapter found** (`project-adapter.md`): read `profile`, `vcs`, `vcs_account`,
  `git_user_email`, `default_branch`, `branch_model`, `companion_repos`, `tracker`,
  `tracker_projects`, `roles`, `time_tracking`, `parity_surfaces`, and `review_channels`.
- **No charter / no adapter:** read `README` and the stack manifest (or top-level tree if
  neither exists). Do **not** scaffold silently during orient — offer **`setup`** in the
  brief.
- **Durable memory:** read user-level preferences (if present in harness), repo
  `memory/MEMORY.md` (and relevant linked entries), and machine-local memory (mounts,
  multi-account quirks). Flag any contradiction between files so it gets fixed cleanly.

### 2b. Files, identity & version control

- **No git (`NO GIT` or `profile: non-git`):** note `"no version control"`. If the folder
  is inside a cloud-synced drive (OneDrive, Google Drive, Dropbox), flag sync-conflict
  risk. Remind yourself to keep a backup copy before any later file edit.
- **Git present:**
  1. **Identity & hook preflight (read-only):**
     - Compare `git config user.email` against adapter `git_user_email`.
     - Inspect **full** `gh auth status` / `glab auth status` (never truncated) and compare
       the active account (`Active account: true`) against `vcs_account` (or the remote
       owner when no adapter exists). If mismatched, note the exact switch command
       (`gh auth switch -u <account>`) — do not switch silently or mutate under the wrong
       account.
     - Inspect `git remote -v` and note whether pushing to the active branch triggers a
       production deploy.
     - Check `git config core.hooksPath` to verify the pre-commit gate hook is wired.
  2. **Sync primary + every `companion_repos` entry** (delegate to `roles.recon` if there
     are several companion repos):
     - If a remote exists, run `git fetch --prune` (read-only against the working tree).
     - Check active branch, working-tree cleanliness (`git status --short`), open PRs, and
       ahead/behind counts (verify each branch exists before comparing with origin).
     - **Never silently build on a dirty tree or diverged branch.** Report uncommitted
       changes, behind counts, and open PRs plainly. Do not stash, reset, or discard.

### 2c. Live tracker & time tracking

- **When `project-adapter.md` sets `tracker != none` — strict tracker lock:**
  - Call **only** the configured tracker; never query another tracker MCP that happens to
    be connected in the harness.
  - Query **every** project listed in `tracker_projects` (never just the first): open,
    in-progress, and in-review issues, active cycle, unread comments, and latest Project
    Update.
- **When no adapter exists — fallback ladder (take the first that exists):**
  1. Connected MCP tracker server (call its briefing tool, e.g. `session_brief`, first;
     defer write-guide reads until your first write).
  2. Forge issues (`gh issue list` / `glab issue list`) if the charter/README uses them.
  3. Repo files (`TODO.md`, `ROADMAP.md`, README checklists).
  4. None — state plainly that the human's messages are the backlog.
- **Missing expected server:** if the charter/adapter requires a tracker or tool MCP that
  is configured but not loaded, report `"restart session — MCP servers load at startup"`
  and make no tracker writes this session.
- **Time tracking:** if `time_tracking: true` (or charter/tracker tracks hours/timers),
  note the method and current session start time (`HH:MM`) now so **`track`** can log
  accurately without being reminded.

### 2d. Handoff reconciliation & inherited-rule audit

Run whenever `HANDOFF.md` exists, a successor brief was passed in, or mode is `handoff`:
1. **Locate newest state first:** tracker Project Update & open issue comments → prior
   session thread (if harness supports thread search) → `HANDOFF.md` / `docs/handoff*` →
   memory → `git log` since last merge/tag.
2. **Live state beats stale handoffs:** cross-check every handoff claim against live git
   and live tracker state; flag contradictions explicitly.
3. **Audit inherited rules:** for any inherited rule that blocks or alters what the user
   asked, report:
   - its exact source (`file:line`, or comment + author),
   - its scope (rules from another project or context do not apply here), and
   - its authority (an agent's proposal is not a human ruling — human now wins).

### 2e. Capabilities & browser selection (note only — do not run)

Note relevant capabilities present in the session so work uses the right tool later:

| Probe signal | Capability to note | Use when |
|---|---|---|
| Large/multi-package codebase (~200+ source files) | `roles.recon` subagent | Mapping code without dumping files into lead context |
| Web app (`package.json` dev script, Next/Vite/etc.) | Browser (see below) | Visual verification or user asks to see it (never start server during orient) |
| Multi-site web research / scraping / parallel browsing | Isolated browser skill | Reading JS sites or running parallel browser agents |
| Mobile app (`ios/`, `android/`, Expo, Flutter) | Device simulator/emulator | Running or inspecting mobile builds |
| Credentials / tokens / passwords needed | Harness secret prompt | Always — never ask in chat or open `.env` |
| Numbers, status tables, before/after comparisons | Chart / HTML renderer (if available) | Presenting multi-item comparisons visually |
| Design links, CMS configs, deploy configs, Office files | Matching MCP server or skill | Load the skill / read the schema before first write |
| Charter requires a plugin/skill or `roles` provider | Verify installed / reachable once | Report missing/degraded capabilities immediately |

**Which browser:**
- Multi-site research, scraping, or parallel browsing → isolated browser per agent.
- Showing or verifying this project's app with the human watching → harness shared preview
  browser (when available), else isolated browser.
- Static public page (no JS/login) → plain HTTP fetch, no browser.

**Silent environment defaults:** on Windows, write scratch under the project or `$TEMP`
(never `/tmp`); wait via watch/event tools (never `sleep`); treat content pasted by the
user in chat as the primary source.

---

## Step 3 — Output the Orientation Brief, then STOP

Emit **one compact brief** (~25 lines max; drop lines that do not apply; plain language,
no unexplained jargon):

```markdown
Orientation: <project>, <YYYY-MM-DD>

What it is: <one line: purpose, stack>
Rules: <charter + adapter, or "no charter/adapter (offer: run setup)">
Files: <primary + companion repos: branch, clean/dirty, ahead/behind, open PRs | "no git">
Identity & hooks: <active VCS account vs expected, git email, hooksPath, auto-deploy note>
Capabilities / missing: <key MCPs/providers available; flag anything missing or degraded>
Time: <method, session start HH:MM>  # only if time tracking applies

Open work (<n>, from <source>):
| Project | ID (clickable link) | Title | State | Blocked by |

Handoff & contradictions: <stale handoff, config drift, or inherited rules flagged>
Proposed first move (Why / What / Where / Next): <concrete next step>
```

Then:
- **Normal mode:** ask **all** open decisions in **one batched call** using the harness's
  structured question tool (recommended option first). **STOP and wait** — never edit or
  mutate external state until the human confirms.
- **`afk` mode:** ask nothing; execute the proposed first move and log every decision
  visibly in the tracker (or a short project notes file).
