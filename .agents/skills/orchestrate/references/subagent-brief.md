# Subagent spawn-brief template

Copy, fill, and pass as the subagent prompt. Every field is load-bearing — an omitted
field is how a subagent collides on a shared DB, kills sibling processes, or refuses a
human-authorized action.

```
JOB (one executable objective):
  <e.g. "Implement ABC-182 return-to-card fix and add a targeted regression test.">

ROLE & MODEL: <recon | builder | reviewer_code | reviewer_ux>  # from project-adapter.md
  # Include any user-requested reasoning effort tier (e.g. Low / Medium / High).

AREA YOU OWN (files/dir/surface — do not touch anything outside it):
  <e.g. "src/components/board/** only">
  # Parallel agents MUST have disjoint files AND respect shared-resource locks
  # (one local DB/full-gate at a time; one agent per shared CMS canvas).

SHARED-PATTERN LOCK / ACTIVE OVERRIDES:
  <Conventions/classes/tokens to reuse; pinned visual references (URLs, screenshots, or
   sibling-product UI); locked copy/punctuation/typography bans; plus any in-session human
   overrides verbatim. If resuming a dirty tree, state: "Do NOT trust partial edits already
   in the tree.">

CODE DISCIPLINE: apply the ponytail skill (laziest working solution; never shortcut UX).
  # Omit for read-only recon/review jobs. For frontend/native UI work or reviewer_ux jobs,
  # also require the impeccable skill (craft-floor before edits; critique/audit for review).

GIT:
  - Shared checkout: do NOT stage, commit, or push. Return your changes to the lead.
  - Isolated worktree: commit finished work to your worktree branch; do NOT push.

PROCESS & RESOURCE HYGIENE:
  - Headless browser only (unless explicitly authorized; max 2 headful).
  - Track and kill ONLY PIDs you start. NEVER run global taskkill/pkill.
  - No detached heavy background servers or gates.
  - For long jobs, checkpoint progress to <scratch/partial-results-path>.

RETURN (short + structured — NO file dumps or raw transcripts):
  - Summary of findings / changes + exact file paths touched
  - Exact verification commands run & observed results (and what was NOT proven)
  - Blockers, risks, or open questions
```

## Notes

- **Read-only vs write jobs:** recon and review jobs say `"do not edit files"` and omit
  the `ponytail` line. Coding jobs require `ponytail` every time.
- **Unanchored review jobs:** do NOT paste the builder's reasoning into a `reviewer_code`
  or `reviewer_ux` brief — give the reviewer only the spec/ACs and the diff/paths to read
  fresh.
- **Result size is a scope signal:** if an honest RETURN won't fit in a short structured
  block, the JOB was too broad — split it next time.
