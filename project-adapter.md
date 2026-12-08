---
# project-adapter — the platform seam for davis-dev-skills.
# Every skill reads this file first instead of hardcoding platforms, accounts, or model IDs.
# `setup` fills these in; edit by hand or re-run `setup` (migrate mode) whenever tooling changes.
profile: code                        # code | cms | non-git
vcs: github                          # github | gitlab | plain-git | bitbucket | none
vcs_cli: gh                          # gh | glab | git | none
vcs_account: "barjuandavis"          # expected CLI login/org (checked by orient & vcs)
git_user_email: "22675058+barjuandavis@users.noreply.github.com" # expected commit author email (checked by orient & commit-gate)
default_branch: main
branch_model: feature-pr             # feature-pr | rolling-staging | direct-main
companion_repos: []                  # YAML list (e.g. [] or [../design-system]); synced in lockstep
tracker: github-issues               # linear | jira | github-issues | gitlab-issues | custom-mcp | none
tracker_projects: ["barjuandavis/OpenChatCut"] # YAML list of all tracker projects checked by orient & track
issue_id_prefix: ""                  # used in commit messages + branch names ("" if none)
commit_convention: "<imperative summary>" # e.g. "<issue-id>: <imperative summary>"
time_tracking: false                 # true | false (rule: 1 agent = 1 count; 3 parallel = 3x)
review_channels:                     # any subset, in priority order
  - pr-review
  - interactive-checkpoint
human_reviewer: barjuandavis
roles:                               # single source of truth for model routing (never put IDs in AGENTS.md)
  lead: antigravity/gemini-4-neon    #   PM / orchestrator / synthesis
  recon:                             #   YAML list: read-only exploration, doc extraction (free tiers allowed here only)
    - antigravity/gemini-4-hydrogen
    - claudeAgent/claude-haiku-5-5
  builder:                           #   YAML list: implementation fallback chain (first healthy model wins)
    - claudeAgent/claude-sonnet-5-5
    - antigravity/gemini-4-neon
  reviewer_code: claudeAgent/claude-opus-5-5  # independent adversarial code/guard review + 2-strikes escalation
  reviewer_ux: claudeAgent/claude-opus-5-5    # design, accessibility, and two-way UX copy review
gate_fast_command: "npm run lint && npx tsc -b"  # fast check per commit (typecheck/lint/unit)
gate_full_command: "npm test && npm run build"   # full suite once per wave/PR, serially (e2e/db/build)
prototype_storage: scratch           # scratch | committed (e.g. docs/specs/)
parity_surfaces: []                  # YAML list of companion surfaces checked before release (e.g. [])
outward_actions_need_yes:            # each action requires its own explicit yes
  - push
  - merge
  - deploy
  - publish
  - migrate
  - bulk-tracker-write
mcp_servers: [openchatcut]           # YAML list of wired MCP server names (informational, e.g. [])
---

# Project adapter

This file is the seam that keeps the davis-dev-skills workflow platform-agnostic and
drift-free. The values above are read by `orient`, `orchestrate`, `commit-gate`, `review`,
`release`, `track`, `vcs`, and `handoff`. Change your tracker, model routing, or release
flow by editing this file — never hardcode model IDs or platform details in `AGENTS.md`.

When a value is `none` or empty, skills degrade gracefully (e.g. `tracker: none` skips
issue-state steps and uses `HANDOFF.md` + PR/interactive-checkpoint; `profile: non-git`
skips git ceremony and applies deliverable verification gates).
