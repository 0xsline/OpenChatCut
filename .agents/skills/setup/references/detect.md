# setup — detection reference

Detail for Step 1 (DETECT). Run `scripts/detect.sh [dir]` first — it emits `key=value`
lines and does everything below mechanically. Read this only to interpret ambiguous output
or when POSIX `sh` is unavailable. The script is **read-only**.

## New vs existing project
- **New** = no `.git` (or empty repo) AND no `AGENTS.md`/`CLAUDE.md` AND no `memory/`.
- **Existing** = any of `git_repo=yes`, `has_agents_md=yes`, `has_claude_md=yes`,
  `has_memory=yes`, `has_adapter=yes`. Switch to MERGE mode (`references/merge.md`).

## Profile detection
- **`code`** — app/library source code in git with a build/test/lint manifest.
- **`cms`** — git repo tracks ops docs/specs/scripts, while the live runtime is an
  external CMS (e.g. Webflow, Prismic, Sanity studio) with its own staging/publish step.
- **`non-git`** — no `.git` folder (or pure client deliverables: decks, SoWs, research,
  spreadsheets). Skip git hooks and PR ceremony; enable deliverable verification gates.

## VCS & identity
Map from `git remote get-url origin`:

| remote host | `vcs` | `vcs_cli` | note |
|---|---|---|---|
| github.com | github | gh | check `gh_active_account` against expected `vcs_account` |
| gitlab.* | gitlab | glab | check active `glab` user against expected org |
| bitbucket.* | bitbucket | git | PRs via web |
| local repo, no remote | plain-git | git | include `interactive-checkpoint` |
| `git_repo=no` | none | none | set `profile: non-git` |

Also inspect `git_user_email` and `core_hooks_path` — cloned repos often inherit a global
work email on a personal project (or vice versa) and leave `.githooks/` unwired.

## Stack → `gate_fast_command` vs `gate_full_command`
Infer the fast mechanical gate from the manifest; confirm with the human:

| manifest | stack | typical `gate_fast_command` |
|---|---|---|
| `package.json` | node | chain of `typecheck`, `lint`, fast unit tests (check if `gate:fast` exists) |
| `pyproject.toml`/`setup.cfg` | python | `ruff check . && pytest -q` |
| `go.mod` | go | `go vet ./... && go test ./...` |
| `Cargo.toml` | rust | `cargo clippy -- -D warnings && cargo test` |
| `Gemfile` | ruby | `bundle exec rspec` |
| `pom.xml` / `build.gradle` | java | `mvn -q test` / `./gradlew test` |
| none detected | — | leave blank (hook self-skips); use CMS/deliverable verify recipes |

Keep `gate_fast_command` fast and deterministic (seconds, no browser/DB lock). Put heavy
E2E, DB-backed suites, and full production builds in `gate_full_command` (run serially
once per wave/PR). Verify a detected test script actually runs tests — a `test` command
that exits 0 with 0 test files checks nothing.

## Tracker — you must ASK
Prompt the human (`linear | jira | github-issues | gitlab-issues | custom-mcp | none`) and
ask for all `tracker_projects` that belong to this workspace. On `none`, drop
`issue_id_prefix`, strip `tracker-in-review` from `review_channels`, and create
`HANDOFF.md`.

## Existing MCP
If `has_mcp=yes`, list server **names** only from `.mcp.json`. Never open `.env` or
print secret values. Flag any plaintext key found in `.mcp.json` immediately.
