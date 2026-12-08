---
name: memory
description: >
  Durable memory convention across three tiers — user-level cross-project preferences,
  git-versioned repo memory/ (MEMORY.md index + one-fact files), and machine-local memory
  — kept strictly separate from live tracker work state. Use during orient to load
  memories, immediately on the same turn whenever the human says "record this" or "take
  note", when a preference repeats across projects (promote to user-level), or whenever a
  durable correction, constraint, or machine quirk is learned.
license: MIT
---

# memory — three-tier durable memory

Four stores, four jobs — never mix them:

| Store | Scope | What belongs here |
|---|---|---|
| **User-level memory** (harness user/global memory) | Cross-project, all repos for this person | Standing interaction & workflow preferences (question tool, table format, design system, browser defaults, chat language, outward-action rules). **Promote here after the 2nd cross-project repeat** so you never re-teach it. |
| **Repo `memory/`** (git-versioned at repo root) | One project, travels with the team | Durable non-obvious technical/domain facts, project decisions, feedback with its *Why* and *How to apply*. **Never** OS-specific absolute paths or personal machine quirks. Skip on upstreamable OSS forks where repo cleanliness forbids AI files (use machine/user memory instead). |
| **Machine memory** (harness local store) | This physical computer only | Local drive mounts (e.g. synced cloud-drive mount vs cloud MCP), multi-account CLI quirks (`gh auth`), machine identifiers, local tool breakages, absolute repo paths. |
| **The tracker** (`track` skill) | Live work state | Issue status, blockers, mid-flight work, wave progress. **Never** in any memory file. |

Read user-level memory, repo `memory/MEMORY.md`, and machine memory during **`orient`**.

---

## Precedence & same-turn discipline

- **Precedence:** `human now > live tracker > AGENTS.md > project-adapter.md > memory/`.
  When memory contradicts a higher source (e.g. model routing changed in
  `project-adapter.md`), **fix or delete the stale memory in the same turn**.
- **Same-turn write trigger:** whenever the human says `"record this"`, `"take note"`, or
  gives a clear standing correction, **write the memory in that same turn** and show the
  exact file path updated — never defer it to handoff.
- **Durable vs session-only tagging:** if the human says `"for today"` or `"only this
  session"`, treat it as **session-only** (do NOT persist it as a standing rule). When
  ambiguous, note explicitly whether you stored it as durable or session-only.

---

## Repo `memory/` structure & file format

```
memory/
  MEMORY.md          # index: one line per fact ("- [Title](slug.md) — hook")
  <slug>.md          # one file per durable fact
```

Each `memory/<slug>.md`:
```markdown
---
name: <kebab-slug>
description: <one line — written for recall, not decoration>
metadata:
  type: user | feedback | project | reference
---

<The fact in 1-2 plain sentences.>

Why: <dated origin — absolute YYYY-MM-DD date, who decided, context.>

How to apply: <what to do differently because this fact is true.>
```

- `feedback` and `project` entries require **Why** and **How to apply**; `user` and
  `reference` entries may omit them when self-contained.
- Cross-link related repo memories with `[[slug]]` (no `.md`, no path).
- Keep `MEMORY.md` in sync on every add, rename, or delete — an unindexed file is lost.
  See `assets/memory-entry.md.tmpl` for a blank template.

---

## What to persist vs what NOT to persist

**Persist:**
- Standing preferences (promote to **user-level** on 2nd cross-project repeat).
- Human corrections / pushback + their *Why* and behavioral change.
- Non-obvious project constraints or external resource pointers (pointer only, not a copy).
- **Machine quirks immediately to machine memory** the first time the human corrects a
  local path/mount, CLI account flip, or wrong-account cloud connector.

**Do NOT persist:**
- Anything derivable from code or `git log` (architecture, past bug fixes, file layouts).
- Live work state (belongs in **`track`**).
- Session-only overrides or one-off clarifications.
- Secrets, credentials, tokens, or `.env` values.

---

## Hygiene & recall caution

- Scan `MEMORY.md` and grep `memory/*.md` before adding — update existing entries instead
  of creating near-duplicates.
- Delete overturned or stale memories (file + `MEMORY.md` line together).
- **Verify before acting:** if a memory names a file, flag, model, or tool behavior,
  confirm it still holds today; if not, update or delete it on the spot.
