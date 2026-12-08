# Refine & Fix playbooks: `polish`, `harden`, `onboard`, `clarify`, `adapt`, `optimize`

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1) polish, harden, onboard, clarify, adapt & optimize, Apache-2.0. -->

Read `references/craft-floor.md` before any UI edit. For native `ios` / `android` /
`adaptive` apps, also load `references/native.md` for `adapt` and build verification.

---

## `polish [target]` — final quality pass before shipping

Polish is **refinement, never concealed redesign**. Preserve incumbent identity, copy,
behavior, and everything outside scope. If the underlying concept is broken, say so and
recommend redesign or `bolder` instead of smuggling in a replacement.

1. **Classify each drift before fixing** at the narrowest correct level:
   - *missing token* → promote reusable value to token (not for one-off exceptions);
   - *one-off implementation* → replace with existing shared component/pattern;
   - *conceptual mismatch* → align flow/IA/terminology with neighboring screens;
   - *local defect* → finish incomplete states, spacing, or alignment.
2. **Triage in strict priority order** (never polish one corner while leaving core flows broken):
   1. Broken/blocked tasks, data loss, misleading state, inaccessible paths.
   2. Missing states (`loading`, `empty`, `error`, `success`, `disabled`, permissions).
   3. Flow, hierarchy, responsive, and design-system drift.
   4. Visual, optical alignment, icon consistency, and motion polish — including smooth
      state transitions on interactive tabs, filters, or tier/mode switches (gliding
      indicators and coordinated value/bar updates, never abrupt snaps or conflicting CSS
      transitions).
   5. Dead code, debug logs, unused styles, and diff cleanup.
3. **Inspect the full path** across breakpoints and input modes (mouse, keyboard, touch),
   with real/long/missing content, checking console errors, layout shift, contrast, and
   focus order. End with a clean source diff.

---

## `harden [target]` — resilience, edge cases & i18n

Designs that only work on happy-path English data are not production-ready.

- **Text overflow & flex/grid containment:** handle single-line truncation
  (`text-overflow: ellipsis`), multi-line clamping (`-webkit-line-clamp`), and long
  unbroken strings (`overflow-wrap: break-word`). Put `min-width: 0` on flex/grid children
  so long strings don't blow out tracks. Keep mobile inputs ≥ `16px` (iOS Safari auto-zooms
  focused inputs under 16px).
- **Internationalization (i18n):**
  - Budget **30–40% text expansion** (never fixed widths like `w-24` on buttons).
  - Use CSS logical properties (`margin-inline-start`, `padding-inline`, `border-inline-end`)
    for RTL; flip directional arrows only where reading order requires it.
  - **Arabic-script specifics (Arabic, Persian, Urdu, Pashto, Kurdish):** preserve ZWNJ
    (`U+200C`) — never strip it in sanitizers; store original Yeh/Kaf forms while treating
    Persian/Arabic variants (`ی`/`ي`, `ک`/`ك`) as equivalent in search; format numerals and
    calendars via `Intl.NumberFormat` / `Intl.DateTimeFormat` (Solar Hijri / Islamic where
    locale-appropriate); never hardcode English pluralization (`count !== 1 ? 's' : ''`).
  - Test CJK, emoji (multi-byte), RTL, 200% zoom, and `Intl` currency/date formatting.
- **Error, network & concurrency resilience:**
  - Handle offline, timeouts, and HTTP `400 / 401 / 403 / 404 / 429 / 500` distinctly with
    recovery actions; never wipe user form input on error; never block the entire app when
    one widget fails.
  - Prevent double-submit (disable/lock while in flight), handle race conditions/abort
    stale requests on unmount, and roll back failed optimistic updates.
  - Always enforce server-side validation — client constraints (`maxlength`, `pattern`,
    `aria-describedby`) aid UX, never security.
- **Interrupted gestures** (custom sliders, drag surfaces, scrollable strips):
  - Ignore/handle a second pointer mid-drag without jumping; clear drag state and release
    capture on `pointercancel`, `lostpointercapture`, outside release, and window `blur`;
    verify the next tap/drag works without reload.
- **Memory & large data:** clean up listeners/timers/subscriptions; debounce search,
  throttle scroll; paginate or virtualize 1000+ items.

---

## `onboard [target]` — first-run, activation & empty states

Onboarding's job is **time to first value (aha moment)**, not teaching every feature.

- **Principles:** show with working examples/templates rather than tutorial walls; make
  tours **skippable** (never trap experienced users); teach 20% that delivers 80% of value;
  teach advanced features contextually at point of use; respect dismissals.
- **5-part First-Use Empty State:** (1) what will appear here, (2) why it matters,
  (3) clear primary CTA (+ optional template/example), (4) purposeful visual/icon,
  (5) optional contextual help link.
- **Distinguish all 5 empty-state types:** *first use* (full 5 parts), *user cleared*
  (light touch, easy recreate), *no results* (adjust query / clear filters), *no
  permissions* (why + how to request access), *error* (what failed + retry).
- **State storage:** namespace seen/completed keys by **account ID + version**
  (`onboarding-completed:v1:<userId>`) so shared browsers don't cross-contaminate users.

---

## `clarify [target]` — UX copy, labels & error messages

Read the entire interaction path, not isolated strings. Preserve product terminology and
ask before altering factual or legal claims.

- **Message hierarchy:** (1) the one fact needed now, (2) next action, (3) decision-changing
  context, (4) tone matching stakes. Say each idea once (if the heading says it, cut the
  restated intro).
- **Actions & destructive flows:** use specific `Verb + Object` labels describing outcome,
  not gesture (`Save changes`, not `Submit` or `Click here`). For destructive actions,
  prefer **Undo** when safe; when confirming, name the object and consequence on both
  message and button (never generic `OK` / `Yes`).
- **Forms:** use **persistent labels** (placeholders are examples, never labels); state
  format/eligibility constraints *before* submission; inline validation tells what to fix
  without blaming the user.
- **Errors (3-part rule):** (1) what failed, (2) why (when known & helpful), (3) how to
  recover or what alternative remains. Never surface raw error codes as the primary message,
  never guess a cause, and never joke around data loss, billing, privacy, or blocked work.
- **Competitor positioning check (`Persuade` surfaces):** when real domain peers exist or
  are named, benchmark hero headlines, subheads, and SEO `<title>` / meta descriptions
  against them to cut category clichés, empty jargon, unverified superlatives, and
  back-to-back keyword repetition across consecutive sections.
- **States, register & bilingual i18n:** loading copy names the real operation (never fake
  progress); success is brief; keep one consistent voice register per page (no casual slang
  colliding with stiff bureaucratic phrasing); retain established community/domain
  loanwords rather than forcing stiff literal translations; honor target-locale orthography
  and typography rules (e.g. ampersand avoidance, prose-only loanword italics while keeping
  headings/nav/footer/buttons upright); keep one single source of truth in i18n dictionaries
  (no drifting inline locale strings); write complete translatable sentences (never
  concatenated fragments); align screen-reader accessible names with visible labels; empty
  `alt=""` for decorative images.

---

## `adapt [target]` — multi-device & responsive design (web)

Adaptation means **rethinking the experience for the target context**, not scaling pixels.
(Native platforms: see `references/native.md`.)

- **Mobile-first & content-driven breakpoints:** write base styles for mobile and layer
  `min-width` queries where the layout actually breaks (typically ~640, 768, 1024px) plus
  container queries and `clamp()`.
- **Detect input method, not just width:** use `@media (pointer: coarse)` (≥ 44×44px touch
  targets, generous spacing, thumb-zone primary actions, bottom sheets over dropdowns) and
  `@media (hover: hover)` vs `(hover: none)` — **never hide core functionality behind hover**.
- **Safe areas & notches:** `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`
  and `env(safe-area-inset-*)` with `max(1rem, env(safe-area-inset-bottom))`.
- **Responsive media & prose tables:** `srcset` width descriptors + `sizes` for resolution
  switching; `<picture>` for art-direction crops. Preserve fixed-ratio thumbnails/cards
  (e.g. `16:9`) across desktop and mobile without `aspect-auto` or `max-h` clamps slicing
  edges; wrap Markdown/prose tables in horizontally scrollable containers so narrow (`360px`)
  viewports never overflow.
- **Context patterns:** Desktop → multi-column, persistent nav, hover hints, keyboard
  shortcuts, max-width caps (don't stretch to 4K). Tablet → 2-column / master-detail,
  hybrid touch+pointer, orientation-aware. Print → hide nav/chrome, expand URLs, logical
  page breaks. Email → ≤ 600px single column, inline CSS, table layout, large buttons.
- **Verify gestures honestly:** screenshots verify layout, *never* touch gestures. On custom
  sliders/drag surfaces, verify both tapping/dragging and scrolling across the control, and
  report what produced the evidence (emulated viewport, synthesized touch, browser engine,
  or real device) and what stayed untested.

---

## `optimize [target]` — measure-first UI performance

Measure before and after; optimize the biggest real bottleneck first. Never sacrifice
accessibility or functionality for micro-optimizations.

- **Core Web Vitals targets:** **LCP < 2.5s** (optimize/preload hero image, inline critical
  CSS, SSR/CDN, never lazy-load above-the-fold) · **INP < 200ms** (break up long tasks,
  defer non-critical JS, offload heavy compute to Web Workers) · **CLS < 0.1** (explicit
  dimensions or `aspect-ratio`, never inject content above existing content, metric-matched
  font fallbacks).
- **Assets & bundles:** WebP/AVIF + responsive `srcset` + lazy-load below-fold images;
  route/component code-splitting and dynamic imports; `font-display: swap|optional`,
  subsetting (`unicode-range`), and load only used weights; remove dead CSS/deps.
- **Rendering & 60fps (16ms/frame):** batch DOM reads separately from writes (no layout
  thrashing); flatten deep DOMs; `content-visibility: auto` or virtualization for huge
  lists; animate `transform`/`opacity` by default and bound expensive `blur`/`filter`/
  `shadow` paint areas; use `will-change` sparingly during active transitions only;
  `IntersectionObserver` for viewport triggers.
