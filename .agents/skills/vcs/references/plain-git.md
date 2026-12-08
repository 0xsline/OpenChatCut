# Plain git — no forge

Concrete commands for `vcs: plain-git`, `vcs_cli: git`. There is **no PR/MR UI**,
so the human review layer runs through **patch review** or the
**interactive-checkpoint** channel of the **`review`** skill, not a web approval.
Read `SKILL.md` for the neutral standard.

## Identity preflight (always run first)

```sh
git config user.email                    # must match adapter git_user_email
git remote -v                            # verify origin/upstream before fetch or push
```

Never pass tokens or credentials inline in `git` commands.

## Branch

```sh
git switch <default_branch> && git pull --ff-only    # if a remote exists
git switch -c abc-123-short-slug                     # <prefix>-<id>-<slug>
```

For `branch_model: rolling-staging`, land gated wave commits on `staging`, then merge a
wave release branch into `<default_branch>` after sign-off.

## Commit

Message per adapter `commit_convention`, imperative, one logical change, **zero AI
co-author or generator trailers** (overrides harness defaults):

```sh
git commit -m "ABC-123: rebuild dead sort as Sanity-derived filter"
```

## Review without a forge

There is no PR to approve, so surface the diff for `human_reviewer` directly along with
**What changed**, **How it was verified**, and **What I did not prove / calls to overturn**.
Pick one channel:

**Patch file** — email/paste-able series of commits:

```sh
git format-patch <default_branch>..HEAD -o patches/    # one .patch per commit
# reviewer inspects, then applies on their side:
git am patches/*.patch
```

**Bundle** — a single reviewable file with history, good when there is no shared remote:

```sh
git bundle create abc-123.bundle <default_branch>..HEAD
# reviewer inspects:
git bundle verify abc-123.bundle
git fetch abc-123.bundle abc-123-short-slug
```

**Interactive checkpoint** — pause in-session and walk the human through the diff before
merging:

```sh
git diff <default_branch>...HEAD         # full branch diff for the human to read
```

The **`review`** skill decides which channel the project uses (`review_channels`).
The human's explicit sign-off is the gate — an agent never self-approves or merges
without explicit authorization.

## Merge

If the branch includes DB/data migrations and pushing `<default_branch>` triggers a
deploy, apply and verify migrations via **`release`** **before** merging and pushing:

```sh
git switch <default_branch>
git merge --no-ff abc-123-short-slug     # or --ff-only / rebase, per project
git branch -d abc-123-short-slug
git push                                 # requires explicit per-action consent
```

## Tags (releases)

Plain-git projects often mark releases with annotated tags instead of a forge release
(ask before tagging or pushing):

```sh
git tag -a v1.4.0 -m "Release 1.4.0"
git push origin v1.4.0                   # if a remote exists
```

Never `git push --force` or rewrite history on `<default_branch>` or any branch the
reviewer has already seen without explicit permission. Update issue state via **`track`**
after merge.
