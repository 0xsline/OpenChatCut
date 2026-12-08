# Custom MCP tracker (`tracker: custom-mcp`)

Concrete operating notes for any internal or custom MCP-backed issue tracker. The neutral
standard lives in `SKILL.md`. Read `project-adapter.md` for all configured
`tracker_projects` (e.g. product project + adoption/ops project) — always query **every**
listed project during **`orient`** and backlog checks.

## Core conventions
- **Clickable links everywhere:** always format issue references as markdown links to the
  tracker's issue URL (`[ABC-123](https://<tracker-host>/issues/ABC-123)`), and include a
  **Project** column in every issue table.
- **Briefing & guide tools:** if the MCP server exposes a read-only briefing tool (e.g.
  `session_brief`), call it first during **`orient`**. Read any write-guide tool before
  your first mutation, not during read-only orientation.
- **Quality checks ("Before it ships"):** write observable, checkable items in each
  issue's verification checklist.
  - Agents may tick checks they **objectively verified** (build, test, API/browser check).
  - Agents **never** tick human-only checks (`review:human`, visual day/night theme QA,
    stakeholder judgment). Leave the issue in **In Review** with open human checks listed
    in the wrap report.
- **Handoff links before Done:** where project rules require a PR/commit/handoff link
  before closing an issue, attach the link before moving to Done.

## Time tracking (`1 agent = 1 count`)
Custom tracker timers typically allow **one active running timer per user**, while agent
waves often run multiple subagents in parallel:
1. **Start the timer** at wave start (on the primary issue or wave lead issue) so live
   tracking is active immediately.
2. **Parallel agent accounting (`1 agent = 1 count`):** when N subagents run in parallel
   (e.g. 3 builders working 20 min each), log each subagent's elapsed wall-clock duration
   on its respective issue (`log_hours` / time entry) — 3 parallel agents = 3× count total.
3. **Verify before wrapping:** query the issue/time report directly to confirm no touched
   issue was left at `0h`. If a session's time had to be reconstructed from git/run
   timestamps, disclose that plainly.

## Actor identity & notification hygiene
- Because a custom tracker MCP token typically authenticates as the human user, calling
  assignment or `"request review"` mutations can trigger self-notifications (e.g. chat
  pings saying `"<User> asked you to review"`). Follow the project's documented review
  transition (usually setting state to **In Review** + summary comment) without triggering
  redundant self-assignment pings.

## Project updates as session handoff
- Post a **Project Update** (using the neutral status-update template in `SKILL.md`) at
  wave releases and session end carrying:
  1. Shipped wave changelog (clickable PR, commit, and issue links),
  2. Issues left in **In Review** with their remaining human checks,
  3. **Next session's first move** so the next **`orient`** picks up cold without a
     `HANDOFF.md` file.

## Draft-first rule
- Before creating/updating >3 issues (backlog grooming, transcript intake, cycle moves),
  present one draft table with Project + Title + proposed change and wait for explicit
  confirmation via the structured question tool.
