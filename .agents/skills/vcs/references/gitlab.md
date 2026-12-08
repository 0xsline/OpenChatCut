# GitLab — `glab`

Concrete commands for `vcs: gitlab`, `vcs_cli: glab`. Read `SKILL.md` for the neutral
standard; this file is the command layer only. GitLab calls them **merge requests (MRs)**.

## Identity preflight (always run first)

```sh
glab auth status                         # inspect FULL output (never truncate)
git config user.email                    # must match adapter git_user_email
git remote -v                            # verify origin/upstream before fetch or push
```

Never pass tokens inline in `git` or `glab` commands.

## Branch

```sh
git switch <default_branch> && git pull --ff-only
git switch -c abc-123-short-slug         # feature-pr: <prefix>-<id>-<slug>
```

For `branch_model: rolling-staging`, commit gated wave issues on `staging`, then cut
`release/<wave>` from `staging` for the MR to `<default_branch>`.

## Commit

Message per adapter `commit_convention`, imperative, one logical change, **zero AI
co-author or generator trailers** (overrides harness defaults):

```sh
git commit -m "ABC-123: rebuild dead sort as Sanity-derived filter"
```

## Push + open MR (requires per-action consent to push)

```sh
git push -u origin abc-123-short-slug

glab mr create \
  --target-branch <default_branch> \
  --title "ABC-123: rebuild dead sort as Sanity-derived filter" \
  --description "$(cat <<'EOF'
## What changed
Rebuilt the inert sort control as a working filter driven by Sanity facets.

## How it was verified
Loaded /solutions, toggled each facet, confirmed the list re-queries and the URL syncs.
No console 404s.

## What I did not prove / calls to overturn
Visual spacing in dark mode needs human eyes. Facet order is alphabetical.

Closes #123
EOF
)"
```

- Shortcut: `glab mr create --fill` derives title/description from commits.
- Use `--draft` while work is in progress; mark ready with `glab mr update <id> --ready`.
- Request review: `--reviewer <human_reviewer-username>` (or `glab mr update <id> --reviewer`).

## Review, pipelines & merge

```sh
glab mr view                     # summary of current branch MR
glab ci status                   # wait for green pipeline before merge
glab mr diff                     # read diff in terminal
```

- Never self-approve or merge without explicit delegation (`"merge accordingly"` /
  `"migrate and merge"`). Scope merges strictly to this session's MRs (skip unrelated and
  automated dependency MRs).
- **Stacked MRs:** retarget the child MR (`glab mr update <child> --target-branch <default_branch>`)
  **before** merging/deleting the parent branch so dependent MRs stay intact.
- **Migrations:** if the MR includes DB migrations and `<default_branch>` auto-deploys,
  apply and verify migrations via **`release`** **before** running `glab mr merge`.

```sh
glab mr merge <id> --squash --remove-source-branch   # or per project convention
```

After merging a `rolling-staging` wave, fast-forward `staging` to `<default_branch>` and
push `staging`. Never force-push a reviewed branch without explicit human permission.
