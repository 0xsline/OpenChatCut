---
name: fork-setup
description: Personal fork conventions, vendored davis-dev-skills layout, git tracking rules, and gates
metadata:
  type: project
---

This repository is `barjuandavis/OpenChatCut`, a personal fork of `0xsline/OpenChatCut` with the twelve `davis-dev-skills` workflow skills vendored into `.agents/skills/` and `.claude/skills/` and tracked in git.

Why: Configured on 2026-12-08 when setting up the personal fork so every AI harness shares one canonical charter (`AGENTS.md`, pointed to by `CLAUDE.md`), platform seam (`project-adapter.md`), repo memory (`memory/`), and pre-commit gate (`.githooks/pre-commit`).

How to apply:
- Keep `AGENTS.md`, `CLAUDE.md`, `.agents/`, and `.claude/skills/` un-ignored in `.gitignore` when merging from `upstream/main` (upstream ignores them by default).
- Keep `skills/openchatcut/` untouched for OpenChatCut's external MCP router skill (`npm run verify:agent-skill`).
- Use Node `24.22.1` (matching `.nvmrc`) for installs, tests, and `npm run desktop:dist:win`; wire `.githooks/` via `git config core.hooksPath .githooks` on fresh clones.
