# Build & context playbooks: `init`, `shape`, `document`, `extract` & new visual work

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1) init, shape, document, extract, new-work & mode-*.md, Apache-2.0. -->

`PRODUCT.md` owns durable product truth. `DESIGN.md` (or the project's UI design-system
doc) owns durable visual tokens and decisions. Keep strategy for a single route/screen
separate from global product truth.

---

## `init` — capture durable product truth (`PRODUCT.md`)

`init` captures **product truth only** — it never invents palettes, fonts, or aesthetic
lanes, and never writes `DESIGN.md`.

1. **Explore first** so the human doesn't repeat obvious facts: scan docs, copy, routes,
   roles, assets, accessibility signals, and form a platform hypothesis (`web`, `ios`,
   `android`, or `adaptive` — mobile web stays `web`).
2. **Interview via the structured question tool** (at most 3 focused questions per round;
   require one real confirmation round before writing a new `PRODUCT.md`):
   - Who is the primary user, in what situation, and what job are they doing?
   - What does the product make possible, and what is its distinct mechanism/position?
   - What durable constraints, assets, real evidence, or stack choices (on greenfield)
     must future work preserve?
3. **Write `PRODUCT.md`** with only confirmed facts and explicitly marked open decisions
   (omit irrelevant sections; never fabricate testimonials, metrics, or claims):
   `## Platform`, `## Stack` *(greenfield only)*, `## Users`, `## Product Purpose`,
   `## Positioning`, `## Operating Context`, `## Capabilities and Constraints`,
   `## Brand Commitments`, `## Evidence on Hand`, `## Product Principles`,
   `## Accessibility & Inclusion`.
   If platform is `ios`, `android`, or `adaptive`, load `references/native.md` before any
   design work.

---

## `shape [feature]` — discovery interview → brief without code

Discover what should be made and how it should work, then **stop before writing code**.

1. **Round 1 (purpose, people, outcome):** ask 2–3 highest-leverage questions via the
   structured question tool — what problem this solves, who arrives and in what mindset,
   what primary action equals success, what is uniquely true here.
2. **Round 2 (only if material gaps remain):** real content/data ranges (min/typical/max),
   required states (first-run, empty, loading, error, permissions, overflow), target
   fidelity, what must remain untouched, and binding platform/a11y/i18n constraints.
   *(Never ask for CSS values or canned aesthetic lanes.)*
3. **Write the smallest useful brief** (3–5 bullets when settled; full 7 parts when
   complex): Job & audience (+ visitor mode) · Outcome & proof · Selected direction ·
   Scope & anti-goals · States & content ranges · Interaction & layout intent (not CSS) ·
   Constraints & open decisions. Present for explicit confirmation and **stop**.

---

## `document` — extract visual system into `DESIGN.md`

Never silently overwrite an existing `DESIGN.md` — show it first and ask whether to
**refresh, overwrite, or merge** (and if the repo uses `DESIGN.md` for architecture or
engineering contracts, confirm an alternate filename such as `UI-DESIGN.md`).

1. **Scan the codebase** in priority order: CSS custom properties (`--color-`, `--font-`,
   `--spacing-`, `--radius-`, `--shadow-`, `--ease-`), Tailwind `theme.extend`, CSS-in-JS
   theme files, token JSONs, shared components (button/card/input/nav/dialog), global
   stylesheet, and live computed styles if runnable.
2. **Stage YAML frontmatter tokens** (only real values actually used — never fabricate
   missing scales): `name`, `description`, `colors` (descriptive slugs preserving canonical
   format: hex or OKLCH), `typography` (role objects: `fontFamily`, `fontSize`,
   `fontWeight`, `lineHeight`, `letterSpacing`), `rounded`, `spacing`, `components`
   (referencing primitives via `{colors.primary}`, `{rounded.sm}`).
3. **Confirm qualitative language** in 1–2 short question rounds: Creative North Star
   metaphor, mood/philosophy & explicit anti-references, descriptive color names, elevation
   philosophy (flat/layered/lifted), and component feel.
4. **Write the canonical 8-section body** (omitting irrelevant sections, preserving order):
   `## Overview` · `## Colors` · `## Typography` · `## Layout` · `## Elevation & Depth` ·
   `## Shapes` · `## Components` · `## Do's and Don'ts`.

---

## `extract [target]` — consolidate reusable patterns & tokens

1. Locate the existing design system / shared UI directory first (if none exists, ask the
   human for preferred location and structure before creating one).
2. **Apply the 3+ reuse rule:** extract only components, type styles, motion patterns, or
   semantic tokens used **3+ times with the same intent** — premature abstraction is worse
   than duplication, and two visually similar controls with different intents stay separate.
3. Build accessible, cleanly typed shared components + semantic tokens, migrate all
   instances, verify visual/functional parity, delete dead one-offs, and update docs.

---

## New visual work (new surface or visual redesign)

### 1. Establish visual authority first
- **Extend an existing surface:** inherit its world and composition; no identity exercise.
- **Established world (even without `DESIGN.md`):** inherit the coherent visual system in
  code; document it rather than inventing a replacement.
- **Redesign:** preserve product truth, content, function, and constraints; replace the
  old visual world cleanly rather than polishing a discarded look.
- **Greenfield / no visual authority:** align on purpose/mode/constraints first, then
  commit a clear visual world.

### 2. Mode composition rules
- **Persuade & Experience:** the world may own the ground, major surfaces, and display
  type — never reduce the world to a sticker on a generic split-hero + equal-card-row
  template, and never paint a non-working "poster" with no real action. Expose the real
  offer and working primary action in the first viewport (or let the artifact lead for
  Experience).
- **Operate:** the page is first a working product of its category. The world lends
  exactly four things: **type, palette, density, and one signature move**. Never let the
  world invent non-standard navigation or costume controls (terminal bezels, ledger paper
  tables).
- **Read:** the world owns the **frame** (masthead, nav rail, ground, openers, code/table
  styling); the **reading column** stays calm (reading face, 60–75ch, real contrast,
  predictable wayfinding).

### 3. Color strategy, typography & anti-slop calibration
- **Pick a color strategy before picking hex/OKLCH:**
  - *Restrained* — tinted neutrals + one accent (default for `Operate` / `Read`, where
    color still does real shell/state/selection jobs);
  - *Committed* — one saturated color owns 30–60% of the surface;
  - *Full palette* — 3–4 named roles;
  - *Drenched* — the surface *is* the color.
- **Light vs dark:** derive from the physical usage scene (who, where, ambient light),
  never category habit.
- **Typography calibration:** `Operate`/`Read` welcome system stacks and workhorse UI
  faces. On `Persuade`/`Experience` surfaces, avoid reflexively defaulting to overused
  AI-training display clichés (*Fraunces, Playfair Display, Cormorant, Lora, Crimson,
  Newsreader, Syne, Space Grotesk, Space Mono, IBM Plex, Inter-as-display, DM Sans,
  DM Serif, Outfit, Plus Jakarta Sans, Instrument Sans*) unless the brief specifically
  earns one.
- **Aesthetic self-check:** AI outputs cluster around four clichés when the brief is open:
  (1) warm cream + thin serif + terracotta/signal-red accent, (2) near-black + neon glow,
  (3) broadsheet hairlines + italic serif + tiny tracked mono labels, (4) flat ink + black
  boxes + hard offset shadows + condensed caps. Legitimate when explicitly briefed; a
  failed self-check when chosen by reflex.

### 4. Direction contract & full-commitment build
Before coding a new surface or redesign, write a compact (~150-word) **Direction Contract**
(kept in a spec/brief — **never** leaked into shipped HTML comments, DOM, or bundles):
- **THESIS:** the one idea this surface owns and the category template it refuses.
- **REFERENCES:** pinned reference sites, screenshots, or sibling-product UI traits that
  must survive future audit/polish passes (or `none`).
- **OWN-WORLD:** palette and component language recognizable even with content removed.
- **STORY:** what the visitor understands, believes, and does.
- **FIRST VIEWPORT:** exact composition, scale (`min-height: clamp(..., 100svh, ...)` when
  fullscreen so mobile URL bars don't jump), and where the working primary action sits.
- **SIGNATURE MOVE:** the one authored visual/interaction/motion moment.
- **INNER-PAGE PARITY:** how shared heroes, pacing, and closing anchors carry the same
  visual world onto secondary pages (About, articles, guides, contact, settings).

Then load `references/craft-floor.md` and build with full commitment:
- First viewport is a thesis, not a generic header; prove with real/labeled-synthetic data.
- Author real content/copy/assets — never substitute glass, gradients, or icon tiles for
  missing substance.
- **Multi-variant HTML exploration:** when comparing 2–3 visual directions or interactive
  hero patterns, ship standalone zero-server HTML files behind a single **Comparison
  Launcher (`index.html`)** with variant tabs, Desktop/Tablet/Mobile (`390px`) viewport
  toggles, motion replay, an optional theme toggle (if multi-theme), and a live token
  drawer.
- **CMS-safe bespoke layouts:** when migrating a bespoke editorial/guide layout to
  Markdown or a headless CMS, parse structured content at build time with a graceful
  plain-prose fallback rather than hardcoding copy in code or flattening the design.
- **Social, OG & thumbnail graphics:** measure exact platform crop bands and avatar safe
  zones first, embed verbatim official brand marks, reuse the site's exact typography and
  anti-slop rules, and prefer a repeatable generator script over one-off manual exports.
- Pace the scroll (vary density and quiet inside one spacing rhythm; real closing anchor).
- Verify rendered desktop + mobile breakpoints (and interactive states) in one batched
  pass, then run independent Layer 1 **`review`** (`roles.reviewer_ux`) before presenting
  to the human.
