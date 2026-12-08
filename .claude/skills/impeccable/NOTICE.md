# Third-Party Notices & Modifications

This skill (`skills/impeccable/`) is a curated, agent-agnostic excerpt derived from
**Impeccable** by Paul Bakaus, upstream release **`skill-v4.12.1`**:

- **Upstream repository:** https://github.com/pbakaus/impeccable
- **Upstream license:** Apache License 2.0 (see [`LICENSE`](./LICENSE))
- **Upstream heritage:** Impeccable originated from Anthropic's
  [frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design)
  skill.

## Modifications made for `davis-dev-skills`

To conform to this repository's portable, token-budgeted `SKILL.md` contract (`DESIGN.md`):
- Condensed `SKILL.md` and consolidated ~35 upstream command playbooks into six one-level-deep
  `references/*.md` files.
- Removed harness-specific directory paths, `allowed-tools`,
  telemetry, binary launcher scripts, live-browser JS bundles, and `font-index.json`.
- Wired cross-references to sibling workflow skills (`**review**`, `**orchestrate**`,
  `**ponytail**`, `**commit-gate**`) and `project-adapter.md` (`roles.reviewer_ux`).

For the full upstream CLI, 62-rule deterministic Rust slop detector, edit hooks, and live
in-browser variant overlay, install upstream directly via `npx impeccable install`.

## Upstream third-party attribution (retained)

The native iOS and Android guidance in `references/native.md` is derived from Impeccable's
`skill/reference/ios.md` and `skill/reference/android.md`, which were distilled from ehmo's
`platform-design-skills` (Apple Human Interface Guidelines and Material Design 3 rules):

- **Original work:** https://github.com/ehmo/platform-design-skills
- **Original license:** MIT
- **Author:** ehmo
