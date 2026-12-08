# GitLab Issues (via `glab issue`)

Concrete commands. Neutral standard is in `SKILL.md`. GitLab issues are **open/closed**;
workflow stages ("In Progress", "In Review") are modelled with **labels** and shown on
**boards**. `glab` auth is ambient (`glab auth status`); never inline a token.

## Create an issue
```
glab issue create \
  --title "Add data-icp attribute to <body> on marketing pages" \
  --description "$(cat body.md)" \   # body = neutral issue template from SKILL.md
  --assignee <username> --label tracking
```
Returns the issue URL/iid. `--yes` skips the interactive prompt (agents run
non-interactively).

## Labels = board state
```
glab issue update <iid> --label "workflow::in-review" --unlabel "workflow::in-progress"
```
Prefer **scoped labels** (`workflow::in-progress`, `workflow::in-review`) — a scoped
label is mutually exclusive, so setting one clears the others in that scope, which maps
cleanly onto board columns. Create them in the project's label settings once.

## Comment + @mention the reviewer
```
glab issue note <iid> --message "@<username> ready for review — criteria met, commit <sha>."
```
`@username` notifies. Use `human_reviewer`'s GitLab username.

## Close / reopen (Done)
```
glab issue close <iid>
glab issue reopen <iid>
```
Done = closed. "In Review" = open with the `workflow::in-review` label (or an open MR).

## Boards
Boards are label-driven and configured in the GitLab UI (Issues → Boards). The agent
moves cards by changing the scoped label above; there is no separate board CLI needed.

## Dependencies / links
```
glab issue update <iid> --link-type blocks --linked-issues <other-iid>   # if supported
```
Otherwise state starts-after/blocks in the description's Dependencies section and
reference `#<iid>`. For merge-request-driven review, open an MR with
`Closes #<iid>` (ties into the **review** skill's `pr-review` and the **vcs** skill).

## Wrap-up checklist
Every touched issue across all `tracker_projects` is in its true state: closed (`Done`)
or `workflow::in-review` labelled with a reviewer @mention (or an open linked MR). If
`time_tracking: true`, record elapsed agent time via `/spend <duration>` quick actions
(`1 agent = 1 count`).
