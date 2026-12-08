# GitHub — `gh`

Concrete commands for `vcs: github`, `vcs_cli: gh`. Read `SKILL.md` for the neutral
standard; this file is the command layer only.

## Identity preflight (always run first)

```sh
gh auth status                           # inspect FULL output (never truncate)
gh auth switch -u <vcs_account>          # switch if active login != adapter vcs_account
git config user.email                    # must match adapter git_user_email
git remote -v                            # verify origin/upstream before fetch or push
```

Never pass tokens inline in `git` or `gh` commands.

## Branch

```sh
git switch <default_branch> && git pull --ff-only
git switch -c abc-123-short-slug         # feature-pr: <prefix>-<id>-<slug>
```

For `branch_model: rolling-staging`, commit gated wave issues on `staging`, then cut
`release/<wave>` from `staging` for the PR to `default_branch`.

## Commit

Message per adapter `commit_convention`, imperative, one logical change, **zero AI
co-author or generator trailers** (overrides harness defaults):

```sh
git commit -m "ABC-123: rebuild dead sort as Sanity-derived filter"
```

## Push + open PR (requires per-action consent to push)

```sh
git push -u origin abc-123-short-slug

gh pr create \
  --base <default_branch> \
  --title "ABC-123: rebuild dead sort as Sanity-derived filter" \
  --body "$(cat <<'EOF'
## What changed
Rebuilt the inert sort control as a working filter driven by Sanity facets.

## How it was verified
Loaded /solutions, toggled each facet, confirmed re-query and URL sync. No console 404s.

## What I did not prove / calls to overturn
Visual spacing in dark mode needs human eyes. Facet order is alphabetical.

Closes #123
EOF
)"
```

- Use `--draft` while work is in progress; mark ready with `gh pr ready <n>`.
- Request review: `--reviewer <human_reviewer-handle>` (or `gh pr edit <n> --add-reviewer`).

## Review, checks & merge

```sh
gh pr view                       # summary of current branch PR
gh pr checks                     # wait for all checks green before merge
gh pr diff                       # read diff in terminal
```

- Never self-approve or merge without explicit delegation (`"merge accordingly"` /
  `"migrate and merge"`). Scope merges strictly to this session's PRs (skip unrelated and
  Dependabot PRs).
- **Stacked PRs:** retarget the child PR (`gh pr edit <child> --base <default_branch>`)
  **before** merging/deleting the parent branch so GitHub does not auto-close the child.
- **Migrations:** if the PR includes DB migrations and `default_branch` auto-deploys,
  apply and verify migrations via **`release`** **before** running `gh pr merge`.

```sh
gh pr merge <n> --squash --delete-branch   # or --merge / --rebase per project
```

After merging a `rolling-staging` wave, fast-forward `staging` to `<default_branch>` and
push `staging`. Never force-push a reviewed branch without explicit human permission.
