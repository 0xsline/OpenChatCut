# Linear (via the Linear MCP)

Concrete commands. The neutral standard is in `SKILL.md`. States: **Todo → In Progress →
In Review → Done** (plus Backlog/Canceled/Duplicate). If your harness defers MCP tools,
load the Linear MCP read/write tools before calling them. Query **every** project in
`tracker_projects` during **`orient`** and backlog checks.

## Find the ids you need first
- Teams: `list_teams` → `teamId`.
- Workflow states (state names differ per team): `list_issue_statuses` with the
  `teamId` → the `id` for "In Review", "Done", etc.
- Users (for @mention / assignee): `list_users` → match `human_reviewer` to a user id.
- Projects: `list_projects`.

## Create / update an issue
`save_issue` is upsert — omit `id` to create, pass `id` to update.
```
save_issue(
  team: <teamId>,
  title: "Add data-icp attribute to <body> on marketing pages",
  description: "<markdown: use the neutral issue template from SKILL.md>",
  project: <projectId>,          # optional
  assignee: <userId>,            # optional
  state: <stateId>,              # optional; the workflow state id
  labels: [<labelId>], priority: 2, parentId: <id>  # all optional
)
```
Write real newlines in `description`, not literal `\n`. Create labels with
`create_issue_label` if a facet doesn't exist yet.

## Move state (the transition you own)
`save_issue(id: <issueId>, state: <stateId>)` — resolve `<stateId>` from
`list_issue_statuses`. Do NOT pass a bare string like "Done"; use the state's id.

## Comment + @mention the reviewer
`save_comment(issueId: <id>, body: "@<username> ready for review — acceptance
criteria met, see commit <sha>.")` Linear resolves `@username` mentions in the body;
get the handle from `list_users`. Use this together with the move to **In Review**.

## Dependencies / relations
Model "starts-after"/"blocks" with issue relations where available, or state them in
the Dependencies section of the description and link the related issue by id/URL.
Parent/child: `save_issue(parentId: ...)`.

## Projects & project updates
- Create/update a project: `save_project(name, description, ...)`.
- Post a status update: `save_status_update(project: <projectId>, health:
  onTrack|atRisk|offTrack, body: "<neutral status-update template>")`.
  Map Overall status → `health`. Do not soften: at-risk means `atRisk`.
- Read prior updates: `get_status_updates`. Documents: `save_document` /
  `list_documents` for durable knowledge.

## Wrap-up checklist
Every issue you touched is in its true final state (`Done`, or `In Review` with a
reviewer @mention), time is logged if `time_tracking: true` (`1 agent = 1 count`), and at
least one project update is posted for the session.
