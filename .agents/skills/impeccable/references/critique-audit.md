# Evaluate: `critique` & `audit`

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1) critique.md, critique-rubric.md & audit.md, Apache-2.0. -->

Both commands are **read-only assessments**: diagnose and prioritize without silently
editing code. For native iOS / Android / adaptive apps, also load `references/native.md`
for native audit dimensions and platform slop tests.

---

## `critique [target]` — scored UX & design review

### Execution model
- **Resolve one concrete target** (prefer a source file/component path over an ephemeral
  localhost port; inspect both source and live rendered output when browser tooling is
  available).
- **Run unanchored:** when invoked as **`review`** Layer 1 (`roles.reviewer_ux`) or via
  **`orchestrate`**, run as an independent read-only pass — never feed the builder's
  self-justification into the critic. If mechanical checks (linter, axe, upstream detector)
  also run, complete the visual/UX design assessment *before* reading deterministic outputs
  so they don't anchor judgment.
- **Honor pinned references:** read any pinned visual references (`PRODUCT.md`, `DESIGN.md`,
  Direction Contract, or prior brief) *before* scoring. Separate hard craft-floor bans and
  WCAG failures from soft aesthetic defaults so critique never strips user-chosen
  reference DNA.
- **Stop any temporary local server** you started for inspection before reporting, unless
  the human asked to keep it running.

### 1. Cognitive load assessment
Evaluate three load types: structure **intrinsic** load (steps, defaults, progressive
disclosure), eliminate **extraneous** load ruthlessly, support **germane** load (consistent
patterns, feedback).

**8-item Cognitive Load Checklist** (0–1 failures = low/good; 2–3 = moderate; 4+ = high/critical):
- [ ] **Single focus** — primary task clear without competing noise
- [ ] **Chunking** — ≤ 4 items per visual group
- [ ] **Grouping** — related items grouped by proximity/shared structure
- [ ] **Visual hierarchy** — obvious what matters first, second, third
- [ ] **One thing at a time** — single decision before moving on
- [ ] **Minimal choices** — ≤ 4 visible options at any decision point (Cowan's working-memory rule: 1 primary + 1–2 secondary buttons, ≤ 5 top-level nav items, ≤ 4 sibling sidebar items before grouping)
- [ ] **Working memory** — no forcing users to recall values from a previous screen
- [ ] **Progressive disclosure** — complexity revealed only when needed

**Common violations to call out by name:** Wall of Options (10+ flat choices), Memory Bridge,
Hidden Navigation (no active state/breadcrumbs), Jargon Barrier, Visual Noise Floor
(everything same weight), Inconsistent Pattern, Multi-Task Demand, Context Switch.

### 2. Nielsen's 10 Usability Heuristics (0–4 each)
Be honest: `4` means genuinely excellent; most real UIs score 20–32/40.
Scale: `0` broken/absent · `1` major gaps · `2` partial · `3` good (minor gaps) · `4` excellent.

1. **Visibility of System Status** — loading, action confirmations, progress, location, inline validation.
2. **Match System / Real World** — user's language, logical order, recognizable metaphors.
3. **User Control and Freedom** — undo/redo, cancel, back, clear filters, `Esc` dismiss.
4. **Consistency and Standards** — same words, same patterns, platform conventions.
5. **Error Prevention** — destructive confirmations, input constraints, smart defaults, draft recovery.
6. **Recognition Rather Than Recall** — visible options, labeled icons, hints, recents, autocomplete.
7. **Flexibility and Efficiency** — keyboard shortcuts, bulk actions, power-user accelerators.
8. **Aesthetic and Minimalist Design** — every element earns its pixel; clear hierarchy, no clutter.
9. **Error Recovery** — plain-language problem + cause + actionable fix near the field; preserves user input.
10. **Help and Documentation** — searchable, contextual, task-focused help without leaving flow.

**Mode applicability:** Heuristics 7 and 10 (or any genuinely inapplicable heuristic) may be
marked `n/a` on `Persuade` and `Experience` surfaces with a one-line reason. Renormalize
the total to `4 × scored_count` (never print `/40` over a partial set) and use percentages:
- **90%+** (36–40/40) **Excellent** — minor polish only
- **70–89%** (28–35/40) **Good** — solid foundation, fix weak areas
- **50–69%** (20–27/40) **Acceptable** — significant improvements needed
- **30–49%** (12–19/40) **Poor** — major UX overhaul required
- **<30%** (0–11/40) **Critical** — redesign needed

### 3. Persona walkthrough (pick 2–3 relevant archetypes)
Walk each selected persona through the primary user action and report **specific elements
that fail them** (never generic advice). Add 1–2 project-specific personas if `PRODUCT.md`
defines `## Users`.

| Persona | Profile & red flags | Best for |
|---|---|---|
| **Alex** (Impatient Power User) | Skips onboarding, wants keyboard shortcuts & batch actions. Flags: unskippable tours, no keyboard flow, slow animations, redundant confirms. | Dashboards, admin, analytics |
| **Jordan** (Confused First-Timer) | Reads literally, hesitates at unfamiliar controls. Flags: icon-only nav, unexplained jargon, no help, ambiguous next steps, silent saves. | Landing pages, onboarding, checkout, forms |
| **Sam** (Accessibility-Dependent) | Keyboard-only, screen reader, 200% zoom, low vision. Flags: click-only actions, invisible focus, color-only meaning, unlabeled inputs, missing live announcements. | Dashboards, forms, analytics |
| **Riley** (Deliberate Stress Tester) | Tests 0 / 1000 items, 100-char strings, emoji, RTL, back/refresh mid-flow. Flags: silent failures, raw error dumps, unhelpful empty states, lost draft state. | Landing pages, checkout, complex forms |
| **Casey** (Distracted Mobile User) | One-handed thumb, interrupted mid-flow, slow 3G. Flags: top-only actions, lost state on tab switch, <44px targets, heavy unlazy assets. | Marketing, checkout, onboarding, forms |

### 4. Severity scale (P0–P3)
- **P0 Blocking:** prevents task completion — fix immediately.
- **P1 Major:** significant confusion, friction, or WCAG AA / platform violation — fix before release. *(Rule of thumb: if a user would contact support, it is at least P1.)*
- **P2 Minor:** annoyance with a workaround — fix in next pass.
- **P3 Polish:** nice-to-fix, minimal user impact — keep P3s short so they don't bury P0/P1.

### 5. Critique report structure
Deliver the full report directly in chat first:
1. **Design Health Score** table (heuristics 1–10, score or `n/a`, key issue, total & rating band).
2. **Design Specificity Verdict:** does this feel authored for *this* product or interchangeable with any category template? Note craft-floor/anti-slop violations and any mechanical findings separately.
3. **Overall Impression** (gut reaction + single biggest opportunity) & **What's Working** (2–3 concrete strengths).
4. **Priority Issues** (top 3–5, P0–P3 tagged): What / Why it matters / Concrete fix / Suggested **`impeccable`** command.
5. **Cognitive Load & Emotional Journey** (checklist failure count, peak-end valleys, high-stakes reassurance).
6. **Persona Red Flags** (concrete failures per selected persona).
7. **Minor Observations** & **Questions to Consider** (2–3 provocative reframing questions).
8. **Close with targeted decisions** (on interactive runs with ≥ 3 Priority Issues): use the harness's structured question tool to ask priority area, tonal intent (if mismatched), and scope — referencing actual findings with 2–3 concrete options.

---

## `audit [target]` — technical UI quality report

Code-level and rendered diagnostic across **5 measurable dimensions** (0–4 each, total `/20`).
Native platforms (`ios` / `android` / `adaptive`) use the native 5-dimension rubric in
`references/native.md`. **Always run `audit` after framework migrations or
HTML-prototype-to-framework ports** before the first commit — ports systematically drop
focus rings, ARIA keyboard support, skip links, contrast tokens, and `Read`-mode layouts.

### Web dimensions (0–4 each)
1. **Accessibility (A11y):** contrast (<4.5:1 body / <3:1 large or controls), `prefers-reduced-motion` (intentional alternative — flag blanket `0.01ms` kills that erase state feedback), ARIA roles/labels/states (including full keyboard support on `tablist`), keyboard order & visible focus (never `focus:outline-none` without replacement), semantic HTML/clean heading outlines (no `<h2>` in footers or hidden confirmation blocks), landmarks & skip links, meaningful alt text, form labels & accessible errors.
2. **Performance:** layout thrashing (interleaved DOM reads/writes), expensive layout-property animations or unbounded blur/filter/shadow, missing image lazy-loading/sizing, `will-change` overuse at rest, bundle bloat, unnecessary re-renders.
3. **Theming:** hard-coded colors bypassing design tokens, broken/untested themes or poor contrast across any shipped surface polarity, inconsistent token usage, non-updating theme switches.
4. **Responsive Design:** fixed widths breaking narrow viewports, touch targets (<44×44px; WCAG 2.5.8 AA floor 24×24 CSS px with spacing exception), **broken touch interactions** (mouse-only drag handlers, missing `touch-action`, stuck drag state on `pointercancel`/`lostpointercapture`/`blur`), horizontal overflow (including Markdown prose tables at 360px), fixed-ratio media clipping, 200% text scaling breakage, missing breakpoints.
   - **RTL check** (only on pages declaring `dir="rtl"`, plus note RTL-script `lang` missing `dir`): flag rendered defects from physical properties (`margin-left`, `padding-right`, `left`/`right` — note `left:50%; transform:translateX(-50%)` is direction-agnostic and valid) or unflipped directional arrows/chevrons. Reduce Responsive score by 1 for pervasive rendered RTL failures.
5. **Implementation Integrity (CRITICAL):** repeated shortcuts, design-system drift, craft-floor bans violated, inner-page drop-off (crafted homepage paired with flat/boxed subpages), cross-section content duplication, duplicate `<title>` brand suffixes, inline hardcoded copy drifting from i18n dictionaries, decorative/misleading content, or generic category-interchangeable structure.

### Audit Health Score bands (`/20`)
- **18–20 Excellent** · **14–17 Good** · **10–13 Acceptable** · **6–9 Poor** · **0–5 Critical**

### Audit report structure
1. **Audit Health Score** table (5 dimensions + total/20 + band).
2. **Implementation Integrity Verdict** (pass/fail with cited file/line evidence).
3. **Executive Summary** (score, P0–P3 counts, top 3–5 issues).
4. **Detailed Findings by Severity (P0–P3):** Issue, Location (`file:line`), Category, Impact, WCAG/Standard violated, Concrete recommendation, Suggested **`impeccable`** command.
5. **Patterns & Systemic Issues** + **Positive Findings** (what to keep).
6. **Recommended Actions:** prioritized command list (P0 → P1 → P2), ending with `polish` when fixes are recommended. Note explicitly what was verified vs untested (e.g. real touch hardware vs emulated viewport).
