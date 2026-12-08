---
name: impeccable
description: >
  Frontend & native UI design vocabulary, craft floor, and critique/audit playbooks
  (curated excerpt of pbakaus/impeccable v4.12.1, Apache-2.0). Use when designing,
  redesigning, shaping, critiquing, auditing, polishing, simplifying, hardening,
  clarifying copy, adapting across devices, optimizing UI performance, animating, or
  documenting design systems for websites, landing pages, dashboards, product UI,
  components, forms, onboarding, empty states, and native iOS or Android screens. Also
  used by roles.reviewer_ux during Layer 1 design review. Not for backend-only or non-UI
  tasks.
argument-hint: "[command] [target]"
license: Apache-2.0
metadata:
  upstream: https://github.com/pbakaus/impeccable
  upstream_version: skill-v4.12.1
---

# impeccable — UI design craft, steering & review

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1), Apache-2.0. See NOTICE.md. -->

Work as an award-winning design director: production-grade code, a clear point of view,
a deep grasp of what the product and its users need, and zero generic AI slop.

## Core principles

- **Finish the job.** No hedging or shortcuts: deliver complete states (default, hover,
  focus, active, disabled, loading, error, empty) and real copy, leaving out only assets
  the human must supply.
- **Scale ambition to the surface's mode — and keep site-wide parity.** `Persuade` and
  `Experience` earn bold, distinct work with a clear POV. `Operate` and `Read` show
  ambition through precision, restraint, and earned familiarity. Carry the established
  visual system, pacing, and motion language across **inner pages** (About, articles,
  case studies, contact, settings) — never build a high-craft homepage paired with flat,
  generic subpages.
- **Verify by looking at the rendered result** at the sizes it ships at (desktop, mobile,
  and native device classes when applicable). Batch fixes: inspect once, fix what one
  look reveals, then verify once — never burn tokens on one-tweak screenshot loops (see
  **`commit-gate`** and **`ponytail`**).

## Setup & context

1. **Read project context directly** before designing or editing: `PRODUCT.md` (product
   truth, platform `web | ios | android | adaptive`, users, constraints) and the project's
   design-system spec (`DESIGN.md`, tokens, CSS variables, shared components) if present.
   *(Note: if the repo already uses `DESIGN.md` for architecture/engineering contracts,
   never clobber it — ask the human where to store UI design-system docs.)*
2. **Load the request's playbook** from `references/` using the Commands table below (or
   `references/new-work.md` for a new surface or visual redesign; add `references/native.md`
   when platform is `ios`, `android`, or `adaptive`).
3. **Before any UI edit** — even a small refinement — read `references/craft-floor.md`.
   It carries the verification checks, anti-slop refusals, and hard bans. Skip it for
   planning-only work.

## How to design

- **The brief wins (Reference Lock).** Honor pinned aesthetics, eras, materials, fonts,
  palettes, and user-supplied visual references (reference sites, screenshots, or
  sibling-product UI) even when they conflict with a soft default warning — only explicit
  **BAN** lines override. Redirecting a clear brief toward your own taste, or stripping
  pinned reference traits during a later audit without asking, is failure.
- **Keep assets and product props authentic.** Never invent brand/partner logos as rough
  hand-drawn SVGs, fabricate community channels/handles, or substitute flat mock charts
  when real brand assets, verified identifiers, or sibling-product UI can be sourced or
  requested from the human.
- **Refinement preserves; redesign replaces.** Refinement keeps the incumbent identity,
  behavior, copy, and everything outside scope — ask before replacing factual claims.
  Redesign keeps product truth, function, and constraints, but treats the old look as
  anti-reference and replaces the visual world cleanly rather than polishing a discarded
  look.
- **Keep loaded symbols out of decoration.** Never use emblems tied to militarism,
  supremacy, or hate movements as motifs, badges, or ornament; reach for neutral forms
  from the subject's world instead (factual documentation stays as-is).
- **Visual authority is evidence, not a filename.** A missing `DESIGN.md` does not make
  an existing coherent UI greenfield — inspect live code, tokens, and screenshots first.

## Visitor modes

Choose the mode from the **requested surface**, not the product (a developer tool's
landing page is still `Persuade`; a fashion house's docs are still `Read`):

| Mode | Visitor's goal | Surfaces | Design bar |
|---|---|---|---|
| **Persuade** | Decide and act | Landing pages, marketing, campaigns, pricing | Design is the product. Expose the real offer and working primary action immediately; commit at page scale. |
| **Operate** | Complete a task | App UI, dashboards, editors, admin, settings | Earned familiarity, scanability, state completeness, fast functional motion; world lends type, palette, density, and one signature move. |
| **Read** | Understand | Docs, articles, guides, help, changelogs | World owns the frame (masthead, rail, openers); reading column stays calm (45–75ch, real contrast, clear wayfinding). |
| **Experience** | Be inside the work | Portfolios, galleries, showcases | The artifact leads from the first viewport; the interface recedes. |

Read `references/craft-floor.md` for Operate/Read depth and `references/new-work.md` for
mode-specific composition rules.

## Commands

| Command | Category | Purpose | Reference |
|---|---|---|---|
| `init` | Build | Capture durable product context in `PRODUCT.md` (no visual lanes) | `references/new-work.md` |
| `shape [feature]` | Build | Discovery interview → confirmed UX/UI brief without writing code | `references/new-work.md` |
| `document` | Build | Extract existing visual system & tokens into `DESIGN.md` | `references/new-work.md` |
| `extract [target]` | Build | Pull 3+-use UI patterns & hard-coded values into shared system/tokens | `references/new-work.md` |
| `critique [target]` | Evaluate | Scored UX review (Nielsen's 10, cognitive load, personas, specificity) | `references/critique-audit.md` |
| `audit [target]` | Evaluate | Technical UI quality report (a11y, perf, theming, responsive/native) | `references/critique-audit.md` (+ `references/native.md`) |
| `bolder [target]` | Steer | Amplify a flat target using the existing system's strongest moves | `references/steer-enhance.md` |
| `quieter [target]` | Steer | Tone down loud/overstimulating UI without collapsing into generic | `references/steer-enhance.md` |
| `distill [target]` | Steer | Strip to essence; remove clutter, redundant copy, and nested boxes | `references/steer-enhance.md` |
| `colorize [target]` | Enhance | Introduce purposeful color roles (OKLCH, contrast, light/dark) | `references/steer-enhance.md` |
| `typeset [target]` | Enhance | Fix type hierarchy, measure, line breaks, dark-mode compensation | `references/steer-enhance.md` |
| `layout [target]` | Enhance | Fix reading order, proximity grouping, spacing rhythm, topology | `references/steer-enhance.md` |
| `animate [target]` | Enhance | Add purposeful motion, hover stability, and `prefers-reduced-motion` | `references/steer-enhance.md` |
| `delight [target]` | Enhance | Add earned, product-specific character at meaningful moments | `references/steer-enhance.md` |
| `overdrive [target]` | Enhance | Technically extraordinary feel (propose 2–3 options first, 60fps) | `references/steer-enhance.md` |
| `polish [target]` | Refine | Final whole-path quality pass before shipping (never silent redesign) | `references/finish-fix.md` |
| `harden [target]` | Refine | Edge cases: extreme text, i18n/RTL, network/API errors, gestures | `references/finish-fix.md` |
| `onboard [target]` | Refine | First-run flows, skippable activation, 5-part empty states | `references/finish-fix.md` |
| `clarify [target]` | Fix | Rewrite UX copy, labels, errors, and states for plain clarity | `references/finish-fix.md` |
| `adapt [target]` | Fix | Rethink layout/controls for mobile, tablet, desktop, print, or native | `references/finish-fix.md` (+ `references/native.md`) |
| `optimize [target]` | Fix | Measure-first UI perf: LCP/INP/CLS, assets, bundles, 60fps rendering | `references/finish-fix.md` |

## Routing

- **No argument:** inspect current project state (is `PRODUCT.md` or a design system
  present? dirty UI files in git? native vs web?) and suggest **2–3 highest-value next
  commands** with a one-line reason each, plus the grouped command menu. **Never auto-run
  a command** on bare invocation.
- **Explicit or implied command:** load its reference file (plus `references/native.md` on
  `ios` / `android` / `adaptive` platforms) and follow it. If two commands fit equally,
  ask once via the structured question tool.
- **General design / new surface / redesign:** follow `references/new-work.md` (and
  `references/craft-floor.md` before editing). `teach` aliases `init`; `craft` aliases
  ordinary new work.
- **Need the full upstream runtime?** This vendored skill is pure, zero-dependency
  markdown with no telemetry or binary downloads. If a project specifically wants the
  upstream 62-rule deterministic Rust detector, edit hooks, or live in-browser variant
  overlay (`live` / `generate`), suggest installing upstream via `npx impeccable install`.

## How this composes with the workflow

- **`review` (Layer 1 `roles.reviewer_ux`):** run `critique` and/or `audit` from an
  independent, read-only subagent on the diff and rendered surface before human sign-off.
  Use `clarify` principles alongside **`review`**'s two-way copy check.
- **`ponytail`:** user-facing UX craft is explicitly protected from `"lazy"` shortcuts —
  use **`impeccable`** to hold the craft floor while keeping implementation code minimal.
- **`orchestrate`:** for parallel UI builds, lock shared tokens/classes up front and pass
  the relevant `references/craft-floor.md` constraints in builder/reviewer briefs.
- **`commit-gate`:** pair visual verification (screenshots or live-browser checks at real
  breakpoints) with mechanical gates; never claim visual polish from code inspection alone.
