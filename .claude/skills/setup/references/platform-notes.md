# Platform & harness notes (Windows, shells & multi-provider workspaces)

Read this reference during **`setup`** or **`orient`** when working on Windows or in a
multi-provider orchestration workspace (e.g. T3 Code). These are recurring operational
traps — record machine-specific facts (like local drive mounts or machine names) in
machine memory, never in repo `memory/`.

## Shells & line endings (Windows)
- **PowerShell strips bare `--`:** running `npm run script -- --flag` in `pwsh` drops `--`
  unless quoted (`'--'`) or invoked via `--%`. Always verify argument forwarding.
- **CRLF noise in git diffs:** enforce `.gitattributes` (`* text=auto eol=lf` for shell
  scripts/source) and inspect `git diff --cached` for whole-file line-ending rewrites
  before committing (cheap/external models frequently rewrite CRLF across dozens of files).
- **Git Bash kills detached GUI processes on exit:** launching Chrome or a long-lived
  background GUI tool from Git Bash terminates it when the subshell exits. On Windows,
  use PowerShell `Start-Process` for intentional GUI launches, and avoid detached heavy
  gate processes entirely (they leak RAM and leave zombie servers).
- **Windows file locks on worktrees:** open editors, watchers, or stray Node processes
  lock `.git`/worktree folders and block worktree cleanup. Kill only the PIDs you started
  before removing a worktree; never run a machine-wide `taskkill /IM node.exe`.

## Package managers & builds
- **`pnpm` v10+ build scripts:** `pnpm` blocks postinstall scripts (e.g. `esbuild`,
  `sharp`) unless explicitly allowlisted via `pnpm.onlyBuiltDependencies` in
  `package.json`. Diagnose native-binary load errors there first.
- **Empty test suites passing 0:** confirm the project's test script fails (or warns)
  when zero test files match — a `pnpm test` that exits 0 with 0 tests provides false
  confidence.

## Multi-account CLI identity
- **`gh` account flips:** when one machine works across personal and org GitHub accounts,
  `gh` uses whichever account was switched to last — causing silent `"Repository not
  found"` errors on fetch/push/PR. Check full `gh auth status` (never truncated) during
  **`orient`** and switch explicitly (`gh auth switch -u <vcs_account>`).
- **`git config user.email` drift:** newly cloned repos inherit the global email. Set a
  repo-local `user.email` matching `project-adapter.md` so commits don't carry the wrong
  identity.

## Multi-provider & browser automation quirks
- **Uneven MCP visibility across providers:** switching models/providers mid-project can
  drop access to an MCP server or browser tool. Run a quick capability check at session
  start and before cross-provider delegation; fail loudly rather than guessing or scraping
  local credential stores.
- **Shared preview browsers:** prefer semantic snapshot locators (`aria-ref` / role
  locators) over pixel coordinates; trigger keyboard shortcuts (e.g. Enter) only after a
  real pointer click focuses the element, not JS `.focus()`.
- **Local drive mounts vs cloud MCPs:** if a machine mounts cloud storage locally (e.g.
  a synced Google Drive mount letter), record that in **machine memory** so agents don't
  query a wrong-account cloud MCP.
