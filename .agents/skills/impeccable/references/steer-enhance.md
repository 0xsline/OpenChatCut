# Steer & Enhance playbooks

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1) bolder, quieter, distill, colorize, typeset, layout, animate, delight & overdrive, Apache-2.0. -->

Read `references/craft-floor.md` before applying any UI edits below. Every command here
operates **inside the established visual world** — if a request actually requires a new
brand identity, route through `references/new-work.md` instead. Hand off to `polish`
(`references/finish-fix.md`) when finished.

---

## Steer commands

### `bolder [target]` — amplify a flat target
- **Scope is sovereign:** touch *only* the named target. Never restyle neighbors or invent
  new colors, fonts, radii, or system primitives without asking the human first.
- **Diagnose why it reads flat:** compare against the rest of the page — flat sections
  usually opt out of the system's own strongest moves (display type at full strength,
  structural devices, motif, pacing).
- **Amplify in the system's vocabulary:** commit to **one decisive move**, then quiet
  everything around it so the move reads clearly. If everything gets louder, the section
  gets flatter. Give the target a distinct density/pace peak in the scroll.
- **Keep claims true:** preserve factual copy; never invent metrics or decorative stock.
- **Skeleton test:** strip the copy mentally — does the bare hierarchy and structure still
  communicate what this section is and why it matters? If boldness lives only in larger
  font sizes, rework the structure.

### `quieter [target]` — tone down loud or overstimulating UI
- **Mode calibration:** `Persuade/Experience` → more restrained palette, whitespace, and
  typographic air while keeping the POV intact. `Operate/Read` → less visual noise,
  flatter containers, less color and motion so the tool recedes into the task.
- **Subtlety needs precision:** "quieter" is *not* generic gray-on-white uniform sans. Keep
  clear hierarchy and character while cutting excess:
  - **Color:** reduce saturation (70–85%), fewer hues, tinted neutrals over pure gray,
    neutrals do the heavy lifting, color reserved for focal/semantic roles.
  - **Weight & chrome:** step down heavy font weights (`900→600`, `700→500`), open
    whitespace, soften/remove unnecessary borders, glows, gradients, and layered shadows.
  - **Motion:** shorter travel distances (`10–20px` vs `40px`), `ease-out-quart`, zero
    bounce/elastic, delete purely decorative motion.
  - **Grid:** snap rogue elements back to consistent alignment and spacing rhythm.

### `distill [target]` — strip to essence
- Identify the **ONE primary user goal** and the 20% of elements delivering 80% of value.
- **IA & interaction:** one primary action, few secondary, hide tertiary via progressive
  disclosure; combine redundant buttons/forms; replace unnecessary modals with inline
  actions; remove steps and smart-default common choices.
- **Visual & layout:** 1–2 brand colors + neutrals (+ semantic colors with non-color cues);
  1 font family, 3–4 sizes, 2–3 weights; flatten nested containers (**never cards inside
  cards**); use spacing/alignment instead of wrapping every group in a card; prefer clean
  vertical flow over cluttered multi-column layouts.
- **Copy & code:** cut filler, active voice, plain language, say each idea once (no intro
  restating its heading); delete dead CSS/components and collapse 12 variants down to 3.
- **Protect:** never remove needed functionality, accessibility labels, or decision-making
  information; document any intentionally removed feature/option.

---

## Enhance commands

### `colorize [target]` — purposeful color roles
- Audit confirmed brand colors, existing tokens, light/dark needs, and contrast gaps first.
- **Build roles, not a bag of swatches:** canvas & elevated surfaces, primary/secondary
  text, action/focus/selection, borders/separators, semantic states (success/warning/error/
  info), and data scales. Prefer **OKLCH** for new web palettes so lightness and chroma
  scale predictably (reduce chroma near white and black; avoid chains of translucent
  overlays that break contrast contextually).
- **Mode dosage:** `Persuade/Experience` can let color own whole regions; `Operate/Read`
  spends accent color sparingly on action, selection, status, and wayfinding.
- **Rules:** tint secondary text on colored surfaces from that surface/foreground hue (never
  washed-out gray); compose alternate themes explicitly (never mechanically invert); when a
  layout alternates contrasting or inverted surface bands, scope `:focus-visible` contrast
  tokens per surface and ensure raster/monochrome partner marks stay legible on every
  shipped surface polarity; never communicate status or data by color alone (pair with
  text, shape, icon, or pattern).
- **Verify contrast:** body text ≥ 4.5:1, large text ≥ 3:1, controls/icons/focus ≥ 3:1 in
  all states and themes.

### `typeset [target]` — typography hierarchy & readability
- Audit authority/fit, role contrast, scale consistency, reading measure, edge-case stress
  (long headings, i18n expansion, 200% zoom, missing weights), and font delivery before
  editing.
- **System rules:** fewest families and roles needed (`Operate/Read`: often one sans family
  with fixed rem roles; `Persuade/Experience`: decisive display contrast); `1rem / 16px`
  ordinary web body floor; prose measure **45–75ch** (tune line height inversely with
  measure); `tabular-nums` for numbers/data; preserve browser zoom & native text scaling;
  use either paragraph spacing *or* first-line indent, not both.
- **Dark-mode perceptual compensation:** light text on dark surfaces needs slightly more
  line height, a touch more letter-spacing, and sometimes one weight step adjustment.
- **Line breaks:** set `text-wrap: balance` on headings/short centered blocks and
  `text-wrap: pretty` on body copy. Hand-break headings only between phrases and check at
  every viewport width.
- **Optical alignment:** apply `text-box: trim-both cap alphabetic` on the text element
  itself (wrap button labels in a `display: block` `<span>` rather than trimming the flex
  container), set `size-adjust` on fallback `@font-face`, and visually verify mixed-case
  x-height centering.

### `layout [target]` — reading order, grouping & spatial rhythm
- **Diagnose with the squint test:** blurred down, can you still name primary, secondary,
  and major groups in reading order?
- **State a spatial thesis** before editing: primary reading/task path, what groups
  together vs separates, what leads, target density/rhythm, and responsive collapse rules.
- **Apply:** use **proximity before containers/borders**; contrast tight intra-group spacing
  with generous inter-group spacing on a documented **4-unit base scale**; use `gap` for
  sibling rhythm; prefer container queries (`@container`) for components reused in multiple
  contexts; keep DOM/keyboard/AT order identical to visual order; ensure touch targets stay
  usable even on compact icons.

### `animate [target]` — purposeful motion & transitions
- **Mode rules:** `Persuade/Experience` → one rehearsed focal sequence rather than repeated
  scroll fades. `Operate/Read` → fast functional feedback/state/continuity; zero page-load
  choreography blocking tasks. Native → follow `references/native.md`.
- **Write a motion thesis:** focal moment (if any), continuity transitions, control
  feedback, and performance budget. Generic fade-and-rise on every section is not a thesis.
- **Timing & easing:** `100–150ms` immediate feedback · `150–300ms` routine state change ·
  `300–500ms` layout/overlay/view transition · `500–800ms` authored focal entrance. Exit
  faster than entrance. Default to `cubic-bezier(0.16, 1, 0.3, 1)` — never reflexively
  bounce/elastic.
- **Hover stability:** never move the hit-target element itself on hover (it slides from
  under a pointer near the edge and flickers). Keep the wrapper stationary and transform a
  child (`.card:hover .card-surface { transform: translateY(-2px); }`). Put optional hover
  `transition-delay` on `:hover` only so leaving is instant.
- **Interactive ambient backgrounds (when briefed):** if a hero or stage uses a
  cursor-reactive (`onhover`) 2D `<canvas>` or procedural pattern, cap `dpr <= 2`, place a
  legibility veil behind headlines/CTAs so geometry never bleeds through text, read colors
  live from CSS custom properties (so theme changes sync automatically), pause offscreen
  via `IntersectionObserver` + `document.hidden`, and render a calm static frame under
  `prefers-reduced-motion: reduce`.
- **Runtime & accessibility:** keep content visible by default (no JS-failure blank pages);
  avoid casually animating layout properties (`width`, `height`, `top`, `left`, margins);
  bound blur/filter/shadow regions; use `will-change` only during active animation; stop
  offscreen/hidden loops; honor `prefers-reduced-motion` with an **intentional alternative**
  (reduce spatial movement while preserving opacity/color state feedback).

### `delight [target]` — earned product character
- Concentrate on meaningful moments (first use, milestone completion, informative waiting,
  humane error recovery, useful discovery) — never manufacture celebration for routine
  clicks.
- State a one-sentence **delight thesis** grounded in the product's own language and visual
  world (generic whimsy is worse than neutral clarity).
- **Guardrails:** never delay/block the primary task, never fake waiting, never joke during
  data loss/money/privacy/access errors, never play unconsented audio, and ensure repeated
  use still feels good the 100th time.

### `overdrive [target]` — technically extraordinary feel
- **Propose before building (mandatory):** think through **2–3 distinct directions**
  appropriate to the surface (sensory craft for marketing; morphing View Transitions /
  virtualized 100k-row tables / streaming validation / spring physics for functional UI;
  Web Workers / OffscreenCanvas / WebGL / WebGPU for heavy data). Present directions with
  trade-offs (browser support, perf cost, complexity) via the structured question tool and
  **wait for confirmation before coding**.
- **Toolkit highlights:** View Transitions API, `@starting-style`, CSS scroll-driven
  animations (`animation-timeline: scroll()` with `@supports` fallback), `@property`,
  Web Animations API, WebGL / WebGPU (always gate on `navigator.gpu.requestAdapter()` with
  WebGL2 + CSS fallbacks), Virtual Scrolling, Web Workers + OffscreenCanvas.
- **Discipline:** progressive enhancement is non-negotiable; target **60fps** (simplify if
  <50fps); lazy-init heavy contexts near viewport and pause offscreen; **never** use
  spectacle to mask weak fundamentals; pick **one** extraordinary moment, not competing
  effects. Verify in a real browser against the wow test, removal test, device test, and
  context test.
