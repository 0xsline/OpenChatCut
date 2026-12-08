# Jira (via the `jira` CLI; REST fallback noted)

Concrete commands. Neutral standard is in `SKILL.md`. States (typical software
project): **To Do → In Progress → In Review → Done**. This uses `ankitpokhrel/jira-cli`
(`jira`), configured once via `jira init` (auth from env/keyring — never hardcode a
token). `issue_id_prefix` is the Jira **project key** (e.g. `ABC` → `ABC-123`).

## Create an issue
```
jira issue create \
  -t Task \
  -s "Add data-icp attribute to <body> on marketing pages" \
  -b "$(cat body.md)" \        # body = neutral issue template from SKILL.md
  -y High -a <assignee-accountId-or-email> -l tracking
```
Prints the new key `ABC-123`. `-t` type, `-s` summary, `-b` body, `-y` priority,
`-a` assignee, `-l` label (repeatable).

## Transition state (the move you own)
```
jira issue move ABC-123 "In Review"     # transition name must match the workflow
jira issue move ABC-123 "Done"
```
List valid transitions if names differ: `jira issue view ABC-123` shows current
status; workflow transition names are project-specific.

## Find work with JQL
```
jira issue list -q 'project = ABC AND status = "In Progress" AND assignee = currentUser()'
jira issue list -q 'project = ABC AND status = "In Review"'
```

## Comment + @mention the reviewer
```
jira issue comment add ABC-123 "[~accountid:<id>] ready for review — criteria met, commit <sha>."
```
Jira mentions use `[~accountid:<id>]` (Cloud) — resolve `human_reviewer`'s accountId
via `jira user search` or the REST `/rest/api/3/user/search` endpoint.

## Dependencies / links
```
jira issue link ABC-123 ABC-124 "Blocks"        # or "Relates", "Depends"
```
Otherwise state starts-after/blocks in the Dependencies section of the body.

## Projects & updates
Jira has no first-class "project update" object. Map the neutral status-update to an
Epic (`-t Epic`) description, or a Confluence page, and link the child issues to the
Epic (`-P ABC-100` parent on create). Keep the report separate from execution issues.

## REST fallback (no CLI)
`POST /rest/api/3/issue` (create), `POST /rest/api/3/issue/{key}/transitions`
(transition — needs the numeric `transition.id` from `GET .../transitions`),
`POST /rest/api/3/issue/{key}/comment`. Auth via env-provided token; never inline it.

## Wrap-up checklist
Every touched issue across all `tracker_projects` is transitioned to its true state
(`Done`, or `In Review` + reviewer mention), worklogs are recorded if `time_tracking:
true` (`1 agent = 1 count`), and the Epic/report is updated if the project moved.
