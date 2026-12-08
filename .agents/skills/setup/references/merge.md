# setup — merge, migrate & MCP reference

Detail for Steps 0 (MIGRATE), 4 (MERGE, never clobber), and 5 (WIRE MCP). Rule:
**preserve existing human decisions, add only what's missing, show a real diff/plan
before writing.**

## The plan shown before writing
Print one line per artifact, then wait for one explicit confirmation:

- `CREATE path` — absent → stamp fresh from template.
- `MERGE path` — exists → append/insert missing sections, shown as diff hunks.
- `MIGRATE path` — existing value changed during re-run → show old vs new diff.
- `SKIP path (already complete)` — already covers what setup needs → untouched.
- `CHARTER path — ask` — existing `AGENTS.md` or `CLAUDE.md` is never resolved silently.

Never print `CLOBBER`. Show real diff hunks, not vague prose.

## Per-artifact rules
- **`project-adapter.md`** — the sole home of platform, identity, and role-routing
  config. If absent: CREATE. If present: preserve human-set keys; in Migrate mode diff
  only the keys being updated.
- **`AGENTS.md` (canonical) + `CLAUDE.md` (thin pointer):**
  - `AGENTS.md` holds all operating rules; `CLAUDE.md` is a 3-line pointer (`assets/CLAUDE.md.tmpl`).
  - If neither exists: CREATE both.
  - If either exists with custom rules: show the diff against the new charter and ask
    the human via the question tool:
    1. **Overwrite** — replace `AGENTS.md` with fresh charter (name what is dropped).
    2. **Merge** — fresh `AGENTS.md` + all existing custom prose folded into
       `## Project-specific notes` (strip any hardcoded model IDs into `project-adapter.md`).
    3. **Keep some, merge** — human names items to keep; drop the rest.
    4. **Keep as-is** — keep existing rules in `AGENTS.md` and point `CLAUDE.md` to it.
  - Always finish with `CLAUDE.md` as the thin pointer so charter drift cannot recur.
- **`memory/MEMORY.md`** — CREATE if absent. If present: SKIP on install; in Migrate mode
  grep `memory/*.md` for stale tracker/model/branch facts contradicting the migration and
  propose diffs to reconcile them in the same pass.
- **`HANDOFF.md`** — CREATE only when `tracker: none` (or human explicitly wants it). If
  present: SKIP (it holds live session state).
- **Git hook** — only when `git_repo=yes` and `profile != non-git`.

## Installing the git hook
1. Use `.githooks/` at repo root (or respect an existing `core.hooksPath`).
2. Copy `assets/hooks/pre-commit`, substituting `{{GATE_COMMAND}}` with
   `gate_fast_command` (never `gate_full_command`).
3. `chmod +x <dir>/pre-commit`, then `git config core.hooksPath <dir>`.
4. If `pre-commit` already exists: don't overwrite — show it and ask whether to chain or
   keep. If `gate_fast_command` is empty, still install so the seam exists (it self-skips).

## Wiring MCP (Step 5, opt-in only)
Merge into `.mcp.json` at repo root:
- Absent: create `{"mcpServers":{}}` and add chosen servers by name/command.
- Present: add only missing server keys; never edit or reorder existing entries.
- **Names and launch commands only.** Never write raw tokens/keys — use `${ENV_VAR}`
  placeholders and tell the human where to set them.
- Record final names in `project-adapter.md`'s `mcp_servers`.

## Client-repo hygiene check
When the project is client-facing, scan all newly created/merged docs for agency names,
internal tool/repo URLs, and personal reviewer emails before finishing.
