---
name: setup
description: >
  Installer and migrator for the davis-dev-skills workflow. Run once in a target project
  (new or existing) to scaffold the operating loop, or re-run in migrate mode whenever a
  project swaps trackers, expands scope (companion repos / multiple sites), or changes
  providers/routing. Detects git, stack, identity, hooks, and existing scaffold; asks one
  batched round via the question tool; writes project-adapter.md, canonical AGENTS.md plus
  a thin CLAUDE.md pointer (eliminating charter drift), memory/, optional HANDOFF.md, and
  a portable git pre-commit hook — always showing a diff/plan before writing. Not for
  day-to-day session starts — invoke orient for that.
license: MIT
---

# setup — install or migrate the workflow

You are installing or migrating the davis-dev-skills operating loop in the current
project. The other eleven skills (`orient`, `orchestrate`, `commit-gate`, `review`,
`release`, `track`, `vcs`, `memory`, `handoff`, `ponytail`, `impeccable`) are already vendored
alongside this one — `setup` writes the platform seam (`project-adapter.md`), canonical
charter (`AGENTS.md` + thin `CLAUDE.md` pointer), `memory/`, optional `HANDOFF.md`, and
the portable git pre-commit hook.

Work through the steps in order. Read `references/detect.md`, `references/merge.md`, and
`references/platform-notes.md` when a step calls for them. Templates live in `assets/`.

---

## Step 0 — Install vs Migrate

Check if `project-adapter.md` already exists at the project root:
- **Absent:** fresh install (new or existing project). Continue to Step 1.
- **Present:** enter **Migrate mode**. Ask the human (via the structured question tool)
  what changed:
  - tracker swap (e.g. Linear → GitHub Issues or custom MCP),
  - scope expansion (new companion repo, extra site, extra tracker project),
  - provider / role-routing change,
  - profile change (`code | cms | non-git`), or
  - partial repair (missing hook, charter drift, identity mismatch).
  In Migrate mode, update **`project-adapter.md`, `AGENTS.md`, `CLAUDE.md`, and any
  contradicting `memory/` entries in the same pass** so the three stores never disagree.

## Step 1 — DETECT (mechanical, read-only)

Run the bundled probe from this skill's directory (read-only, writes nothing):

```sh
sh "<path-to-this-skill>/scripts/detect.sh" .
```

It emits `key=value` facts: `git_repo`, `vcs`, `vcs_cli`, `default_branch`,
`git_user_email`, `gh_active_account`, `core_hooks_path`, `gh_available`/`glab_available`,
`has_agents_md`/`has_claude_md`/`has_adapter`/`has_memory`/`has_handoff`/`has_mcp`,
`mcp_servers`, `stack`, `gate_command_guess`. If POSIX `sh` is unavailable, gather the
same facts using `references/detect.md`. On Windows or multi-provider T3 workspaces, also
skim `references/platform-notes.md`.

Classify **new vs existing**:
- **New:** no git history, no charter, no memory.
- **Existing:** any repo, charter, memory, or adapter present → **MERGE mode** for Step 4.

## Step 2 — ASK (one batched round via the question tool)

Ask only what detection cannot prove, pre-filled with detected defaults. Use the harness's
structured question tool (batched cleanly):

1. **Profile & branch model:** `code | cms | non-git`; for git repos: `feature-pr |
   rolling-staging | direct-main`. Any `companion_repos` or `parity_surfaces`?
2. **Tracker & time tracking:** `linear | jira | github-issues | gitlab-issues | custom-mcp |
   none`, `tracker_projects` list, `issue_id_prefix`, and `time_tracking` (`true | false`;
   default rule when enabled: **1 agent = 1 count**).
3. **Human reviewer & review channels:** `human_reviewer` plus enabled channels in priority
   order (`tracker-in-review`, `pr-review`, `interactive-checkpoint`). Always keep
   `interactive-checkpoint`.
4. **Role routing (`roles`):** concrete model IDs (and fallback lists / effort settings)
   for `lead`, `recon` (free tiers allowed here only), `builder`, `reviewer_code`, and
   `reviewer_ux`. **Model IDs go ONLY in `project-adapter.md`, never in `AGENTS.md`.**
5. **Identity & gates:** confirm `vcs_account`, `git_user_email`, `gate_fast_command`
   (fast unit/lint/typecheck for pre-commit), `gate_full_command` (heavy e2e/db/build for
   wave/PR, optional), and `prototype_storage` (`scratch | committed`).
6. **Client-repo check & MCP opt-in:** is this a client-facing repo? (If yes, strip any
   agency names, internal handles, and personal reviewer emails from committed docs.) Any
   MCP server names to wire into `.mcp.json`? (Names only — never ask for or store keys.)

Do not write until answered. Derive `commit_convention`: with a prefix → `"<issue-id>:
<imperative summary>"`; without → `"<imperative summary>"`.

## Step 3 — Plan the writes

Classify every artifact `CREATE` / `MERGE` / `SKIP` / `CHARTER — ask` per
`references/merge.md`. Show the full plan and diff hunks, then wait for **one explicit
confirmation** before writing anything in Step 4.

Artifacts:
- `project-adapter.md` ← `assets/project-adapter.md.tmpl`
- `AGENTS.md` (canonical charter) ← `assets/AGENTS.md.tmpl`
- `CLAUDE.md` (thin pointer to `AGENTS.md`) ← `assets/CLAUDE.md.tmpl`
- `memory/MEMORY.md` (+ folder) ← `assets/memory/MEMORY.md.tmpl`
- `HANDOFF.md` ← `assets/HANDOFF.md.tmpl` (**only** if `tracker: none` or human asks;
  tracker-backed repos use tracker-first handoffs)
- git pre-commit hook ← `assets/hooks/pre-commit` (wired with `gate_fast_command`, only
  when `profile != non-git` and git repo exists)
- `.mcp.json` — opt-in only

## Step 4 — WRITE (after confirmation)

Follow `references/merge.md`: preserve existing human prose, add only what's missing,
never silently clobber human-set values.

- **Charter model (one canonical + thin pointer):** write all operating rules into
  `AGENTS.md` only. If an existing `CLAUDE.md` holds custom project rules, fold them into
  `AGENTS.md` (per the human's merge choice) first, then replace `CLAUDE.md` with the
  thin pointer (`assets/CLAUDE.md.tmpl`). Never duplicate rules between the two files.
- **Git hook:** copy `assets/hooks/pre-commit` into `.githooks/` (or existing
  `core.hooksPath`), substitute `{{GATE_COMMAND}}` with `gate_fast_command` (never the
  heavy `gate_full_command`), `chmod +x` it, and run `git config core.hooksPath <dir>`.
- **Client-repo hygiene:** before finishing on a client repo, grep the files you wrote
  for agency names, internal repo URLs, or personal emails and strip them.

## Step 5 — WIRE MCP (opt-in only)

Merge chosen server names/commands into `.mcp.json` per `references/merge.md`. **Never
write credentials, tokens, or `.env` values** — reference env vars by name (`${TOKEN}`).
Record final names in `project-adapter.md`'s `mcp_servers`.

---

## Done — hand back

List every path created or updated and confirm:
- `AGENTS.md` is the canonical charter (`CLAUDE.md` points to it);
- `project-adapter.md` is the sole home of platform, identity, and role-routing config;
- the git pre-commit hook enforces `gate_fast_command` mechanically;
- start every future session by invoking **`orient`**.

If any non-obvious setup decision was made (non-default hooks dir, custom gate), record
one entry via **`memory`**.
