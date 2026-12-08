# verify-playbook — driving a change end-to-end

Read this from **`commit-gate`** Step 3 when the smallest real exercise isn't obvious, or
when verifying non-trivial web, integration, CMS, or client-deliverable work.

## The principle

Structural checks (compile, typecheck, lint, unit tests) prove *shape*. They miss wired-
but-inert handlers, 404 assets, SSR/cookie mismatches, OS media-query traps, external
integration config mismatches, shared-CMS co-travellers, and broken deck layouts. Observe
**real runtime or rendered behavior** and judge it against intent — picking the smallest
honest exercise (no token-hungry 20-screenshot sweeps when 1 targeted check proves it).

## Two lanes: change vs regression

- **Change lane (spec-driven):** judge changed surfaces against acceptance criteria /
  design spec. Copy/content changes assert **both directions** (new PRESENT, old ABSENT).
  Interactive work gets behavior assertions, not mere presence checks.
- **Regression lane (baseline-driven):** compare untouched surfaces against the last
  known-good state to catch collateral damage from shared components. Track intentional
  deviations in a ledger and prune after release.
- **Standing invariants:** scan every surface for banned strings, placeholder leakage
  (`Lorem ipsum`, `{token}`), and required design tokens. Promote human-locked copy,
  typography, and technical-SEO bans (forbidden punctuation, duplicate `<title>` suffixes,
  unwanted font bundles, canonical/`hreflang`/OG asset presence) into automated build
  checks whenever a repo has a build gate.
- **Aesthetics are human:** visual taste is judged by `human_reviewer` via **`review`**
  on a real render/preview, never by brittle pixel diffs.

## Recipes by change type

### Code & web
- **Web route / page:** load the real URL; confirm render + changed behavior; inspect
  network & server logs for 404s, 500s, and console errors (a 200 HTML doc hides dead
  images/scripts).
- **Rendering-mode & cookie matrix (SSR / prerendered / SPA):** when touching analytics,
  auth, A/B experiments, or headers, test **all three**: cold SSR load, prerendered page
  load, and client-side SPA navigation — **with cookies already set** (prerendered vs SSR
  cookie mismatches easily slip past unit tests).
- **OS, theme & media-fit checks:** for animations, carousels, or themed surfaces, test
  default and `prefers-reduced-motion: reduce`, plus every shipped theme and contrasting
  surface band (verifying floating chrome, focus rings, and partner/brand marks stay
  legible on every surface) — default headless Chrome hides reduced-motion breakages on
  Windows/macOS. On pages with thumbnails or prose tables, confirm fixed-ratio media isn't
  clipped on desktop and tables scroll cleanly at `360px`.
- **Interactive UI:** perform the real gesture (click, submit, drag, sort, filter) and
  observe state change.
- **API / CLI / query / migration:** call with realistic input + one validation/edge
  case; inspect status, body, exit code, stdout, and actual DB/file side effects.
- **External integration preflight:** whenever touching webhooks, Slack, OAuth, email, or
  third-party APIs, verify the **live integration mode and config** (e.g. HTTP webhooks vs
  Socket Mode, active org/project, callback URLs) — local mocks cannot catch live config
  mismatches.
- **Pure function / library:** exercise boundary inputs; a **`ponytail`** self-check
  (`demo()` / single `test_*`) doubles as the verify.

### CMS & external sites (`profile: cms`)
- **Co-traveller scan (before publish):** inspect the shared draft / staging diff across
  *all* pages/collections to confirm no unintended edits from other work will ride along
  on publish.
- **CDN & unpublish cache-bust check:** after publishing or unpublishing, probe live URLs
  both clean and with a cache-busting query string (`?v=<ts>`) — stale CDN edge caches
  can return 200 for hours on an unpublished URL or cache an early fallback build.

### Client deliverables (`profile: non-git` — PPTX, PDF, XLSX, SoW, proposals)
- **Primary-source arithmetic check:** verify every metric, percentage, subtotal, and
  currency conversion directly against the primary source file (never trust a subagent's
  summary numbers blindly). Include exchange-rate dates when converting currencies.
- **Target-format render & page-fit check:** open or render the final file in its target
  format (e.g. inspect rendered slides/PDF pages) to catch text overflow, clipped tables,
  and broken layouts.
- **Client-copy boundary check:** confirm zero internal agency notes, internal repo URLs,
  unasked placeholders, or wrong-locale spelling leaked into client-facing files.

## Judge, then verdict

State plainly what you observed and whether it matches intent. Any gap or untested surface
must be reported under **`What I did not prove`** — never upgrade *"couldn't test"* into
*"probably fine"*.
