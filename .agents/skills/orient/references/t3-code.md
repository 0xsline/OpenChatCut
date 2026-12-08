# T3 Code harness reference (optional)

Read this reference during **`orient`** (Step 1) **only when the session runs in T3 Code**
(tools carrying `t3-code` / `mcp__t3-code__*` names). Never treat these tools as a hard
dependency on other harnesses.

## 1. Read-only orientation checks (run in parallel)

T3 Code tools can load late: if an initial tool scan misses them, call
`orchestrator_capabilities` once before concluding they are absent. When present, run in
parallel during Step 1:

- `orchestrator_capabilities` — available providers, models, and inherited option schemas
  (use these exact IDs; never guess a model ID).
- `t3_worktree_list` — existing worktrees of this project and their branches.
- `t3_thread_search` (for the project name) — recent threads on this project (feeds Step 2d
  handoff checks; read only the last few turns of the newest match via `t3_thread_read`).
- `list_scheduled_tasks` — recurring jobs already configured (avoid duplicates).
- `list_thread_pull_requests` — PRs already linked to this thread.

Include a one-line `Agents (T3): <providers/models> | worktrees: <n> | scheduled: <n> | linked PRs: <n>`
summary in the Orientation Brief.

## 2. Picking the right T3 mechanism per job

Follow adapter `roles` in `project-adapter.md` for model selection; pick the T3 primitive
by job:

- **Read-only search, mapping, or same-model / default-option subtask** → native subagent
  tool (cheapest; returns directly into this thread).
- **Build, fix, or review on a different model/provider, with explicit options (e.g.
  reasoning effort), or needing an isolated worktree** → `delegate_task`:
  - Read exact provider instance, model, and option names from `orchestrator_capabilities`
    and pass options in `target.options` (not only in prose).
  - Two or more children editing the same repo concurrently → `isolation: "worktree"`.
    **Commit first:** a worktree starts from the last commit; uncommitted edits are not
    copied.
  - Keep each `taskId`. Check with `task_status` only after completion wakes you; stop with
    `task_cancel` (never poll in a loop or use `sleep`).
  - Independent review rounds (`review` Layer 1) → spawn a **new** `delegate_task` per
    round with a new `clientRequestId` (include original brief, prior findings, and open
    objections). Never continue a review by messaging the child thread.
- **Hand off to the next session or start a separate top-level line of work the user
  explicitly requested** → `t3_thread_launch` with explicit `workspaceStrategy` (`root` |
  `existing_worktree` | `worktree` with `baseRef` and `startFromOrigin: false` for stacked
  work). Include `afk` status in `message` if applicable. If a launch errors, check
  `t3_thread_list` before retrying so you do not create a duplicate.
- **Try an alternative without disturbing this thread** → `t3_thread_fork`, then
  `t3_thread_merge_back` if useful.
- **Wait for CI, review comments, or merge readiness on a PR** → `watch_pull_request`,
  then end your turn so T3 wakes you. Call `unwatch_pull_request` before handing back.
- **Recurring checks** → `schedule_task` (check `list_scheduled_tasks` first).

## 3. UI, device, secrets & visual tools in T3

- **Shared browser (showing/verifying this app with the human):** `preview_status` →
  `preview_open` (`profileId` reuses saved logins). Prefer semantic snapshot locators over
  coordinates; close tabs you opened before replying unless the user asked for them.
- **Mobile simulator/emulator:** `device_open`.
- **User-supplied secrets (API keys, tokens, sudo passwords):** `request_secret` — never
  ask for secrets in chat or paste them into files.
- **Charts, status dashboards, visual comparisons:** `html_preview`, then `html_render`.

## 4. PR bookkeeping & delegated-child rules

- Call `link_pull_request` for every PR you create, take over, or push to right away;
  before wrapping, compare with `list_thread_pull_requests` to catch any missing links.
- For human PR review, `write_pull_request_guides` can provide a guided tour of changes.
- **If you are a delegated child** (spawned via `delegate_task`): never call
  `watch_pull_request` or launch threads. End PR work with a single summary line reporting
  the PR URL, head SHA, and check/review state to your parent.
