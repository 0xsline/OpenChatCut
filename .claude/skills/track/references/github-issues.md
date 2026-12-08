# GitHub Issues (via `gh issue` / `gh project`)

Concrete commands. Neutral standard is in `SKILL.md`. GitHub Issues has **no native
"In Review" state** — model board state with a **Project** and/or labels (see below).
Run full `gh auth status` first and verify the active account matches `vcs_account`;
never pass a token on the command line.

## Create an issue
```sh
gh issue create \
  --title "Add data-icp attribute to <body> on marketing pages" \
  --body-file body.md \
  --assignee <login> --label tracking
```
`--body-file -` reads stdin. Returns the clickable issue URL.

## Labels & assignment
```sh
gh issue edit <n> --add-label "status:in-review" --remove-label "status:in-progress"
gh issue edit <n> --add-assignee <login>
```

## Comment + @mention the reviewer
```sh
gh issue comment <n> --body "@<login> ready for review — criteria met, commit <sha>."
```
Use `human_reviewer`'s GitHub login.

## Close / reopen (Done)
When closing an issue, **always strip active `status:*` labels** so closed issues do not
keep stale `status:in-progress` or `status:in-review` tags:
```sh
gh issue edit <n> --remove-label "status:in-progress" --remove-label "status:in-review"
gh issue close <n> --reason completed
gh issue reopen <n>
```

## Board state — the "In Review" convention
Pick ONE convention per repo and stay consistent:
- **Label convention:** `status:in-progress`, `status:in-review`, done = **closed** with
  all `status:*` labels removed.
- **Projects (v2):** update the Status field via `gh project item-edit`.
- **PR linkage (recommended):** open a PR whose body says `Closes #<n>`. `"In Review"` =
  PR open; merge auto-closes the issue = Done (strip `status:*` labels after close).

## Status updates (no native Project Update object)
GitHub Issues has no first-class Project Update feed. Record session/milestone updates in
**`docs/updates/YYYY-MM-DD.md`** (using the neutral status-update template from
`SKILL.md`, linking issues/PRs and naming the next session's first move).

## Dependencies
State dependencies in the issue body and cross-link with `#<number>`.

## Wrap-up checklist
Every touched issue across all `tracker_projects` is closed (with `status:*` labels
stripped) or labelled/linked as `status:in-review` with a reviewer @mention, time is
logged in comments/update if `time_tracking: true` (`1 agent = 1 count`), and
`docs/updates/YYYY-MM-DD.md` reflects what shipped if a milestone landed.
