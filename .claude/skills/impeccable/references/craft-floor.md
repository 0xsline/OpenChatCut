# Craft floor & Operate/Read depth

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1) craft-floor.md & operate.md, Apache-2.0. -->

Load this after the direction is settled and **immediately before any UI edit**, including
small refinements. Build without announcing the checklist. A pinned brief or committed
visual world overrides defaults here *except* lines marked as a **ban**; habit never does.

---

## 1. Verify (check together on the rendered result)

Run these together in one batched look at the shipped sizes — not as one-tweak screenshot
trips:

- **Contrast:** body and placeholder text ≥ 4.5:1, large text ≥ 3:1, controls/icons/focus
  rings ≥ 3:1. On colored surfaces, tint secondary text from that hue or the foreground —
  never washed-out gray.
- **Depth:** shadows carry an offset and a soft blur. A zero-offset colored halo is
  decoration. Declare elevation **once** (border *or* shadow — a 1px border under a wide
  soft shadow is the ghost card). Card radii stay at 12–16px; pills are for small controls.
- **Spacing:** tight groups, generous separation, **more space above a heading than below
  it**. Verify computed values, not guesses.
- **Type:** body measure 45–75ch (65–75ch for long prose), display max 6rem, **tracking
  floor `-0.04em`** (`-0.02` to `-0.03em` usually reads better), `text-wrap: balance` on
  headings, clear scale and weight steps. Test real copy at every breakpoint and fix
  overflow. When prose uses italics (for emphasis or locale loanword rules), load real
  italic font weights rather than faux-oblique synthesis, and keep UI chrome (headings,
  nav, footer, buttons) upright unless the brief styles otherwise.
- **Media & brand assets:** verify fixed-ratio media (e.g. `16:9` thumbnails, cards, hero
  artwork) stays uncropped across desktop and mobile breakpoints — watch for conflicting
  `aspect-auto` + `object-cover` or vertical `max-h` clamps slicing edges. Ensure raster
  and SVG partner/brand marks stay legible on every shipped surface polarity.
- **Motion:** one authored moment — not scattered effects and not the same entrance on
  every section. Exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`) from an
  already-visible default. Reach past transform/opacity (bounded blur, clip-path, mask,
  shadow) only when smooth; always provide an intentional `prefers-reduced-motion` path.
- **States:** default, hover, focus, active, disabled, loading, error, empty — plus real
  content, working controls, responsive composition, and visible keyboard focus.
- **Browser surfaces:** theme the parts you did not draw — text selection, caret, focus
  rings, underline offset, and `font-variant-numeric: tabular-nums` on numeric data.
- **Copy:** the product's own language. Controls name their action; errors name the
  problem and recovery.
- **Coverage:** every brief requirement present and findable within seconds.

---

## 2. Refuse (AI-slop tells & hard bans)

Defaults below are category slop unless the brief's own words explicitly earn them (except
explicit **bans**, which no brief earns back). Spotting one means rewriting the element,
not softening it.

### Page scaffolds
- Equal-size cards of `icon + heading + text` as the default page structure. Cards are
  the lazy container; **nested cards (cards inside cards) are always wrong**.
- The hero-metric template (big number + small label + supporting stats + accent) and
  padded multi-column stat strips (turning basic attributes like `"Free"` or locale codes
  into fake KPI tiles) used as a reflex.
- **BAN — Kicker or eyebrow above a heading:** no brief earns this back. Delete the tiny
  uppercase label above headings and let the heading carry its own weight.
- **Middle-dot separator chains (`·`)** in metadata rows or headers (e.g. `Category · Date · Author`)
  and **em-dash (`—`) overuse** in copy (especially jarring in non-English prose). Prefer
  clean spatial separation, labelled `<dl>` columns, or an editorial byline split.
- **Decorative tag/scope chips** attached to team rosters, event rows, feature cards, or
  article headings when they carry no filter/navigation action.
- **Gimmick chrome & unrequested toy widgets:** ornamental mini-games, decorative ticker
  strips, or persistent animation control rails that distract from the real offer.
- Section numbers (`01 / 02 / 03`) unless sequence itself carries information the reader
  needs.
- A modal for a task that needs neither interruption nor protected focus. Exhaust inline
  and progressive-disclosure paths first.

### Surface habits
- Gradient text (use weight or size for emphasis).
- Glassmorphism and blur as decoration rather than a specific functional effect.
- A vertical accent bar down one side of a rounded box (one-sided border, inset shadow,
  or pseudo-element) in any color or state. Use a full border, tint, or leading icon/label.
- Hard zero-blur offset shadows (`box-shadow: 4px 4px 0`) outside a genuinely neobrutalist
  world.
- Decorative sparklines, progress rings, or soft-shadowed rounded boxes standing in for
  real content.
- Monospace used as a costume for "technical" or "telemetry" metadata rather than for
  actual code, CLI, or raw logs — default to the UI sans/serif family with
  `font-variant-numeric: tabular-nums` for dates, counters, and metrics.
- Hand-drawn approximation SVGs standing in for real third-party/partner brand logos, or
  invented channel names, handles, and UI props not verified against the real product.
- System display faces (`Impact`, `Arial Black`, platform sans) as the display voice of an
  own-world Persuade/Experience page — source and self-host an appropriate face instead.
- Unicode glyphs or emoji standing in for an icon system. Use a real icon library or
  authored SVG in one consistent stroke and weight.
- Geometric masks (`circle`, `polygon`, radial-gradient cutout) approximating an organic
  photographic edge — derive a real alpha matte or cut-out asset, or omit the cutout.
- Picking light or dark mode by category habit — pick it from the physical usage scene
  (who, where, under what ambient light).
- **Real illustration or none:** sketch-style SVG scenes, doodle class names, and
  `feTurbulence` fake grain read as amateur. Crisp vector geometry, diagrams, animated
  linework, and shader effects are fine; SVG imitating shaded/perspectived pictures is not.
- Arbitrary textured backgrounds: `repeating-linear-gradient` stripes and two-axis grid
  overlays require an actual canvas, map, blueprint, or measuring tool beneath them.
- Unlabeled fabricated claims or data: claims come from supplied truth; label any
  demonstration/illustrative values honestly.

The floor holds the mechanics; it never picks the direction. Once checks are green, commit
fully to the chosen world.

---

## 3. Operate & Read mode depth

Apply these additional constraints whenever design **serves** a task (`Operate`: apps,
dashboards, editors, settings, tables) or comprehension (`Read`: docs, guides, changelogs):

- **The product slop test:** familiarity is a feature. Product UI fails through strangeness
  without purpose (over-decorated buttons, mismatched inputs, display fonts in labels,
  gratuitous motion, invented affordances). The tool should disappear into the task.
- **Typography:** one well-tuned sans family is often right; use a **fixed rem scale**
  (tighter ratio 1.125–1.2) rather than fluid `clamp()` headings; keep prose at 45–75ch
  (tables may run wider).
- **Color:** default to **Restrained** — a second neutral layer for sidebars/toolbars,
  standardized semantic state tokens (`hover`, `focus`, `active`, `disabled`, `selected`,
  `loading`, `error`, `warning`, `success`, `info`), and accent reserved for primary
  action, selection, and status.
- **Components & overlays:** ship every interactive state; prefer skeletons over centered
  spinners; build empty states that teach the interface; ensure dropdowns/popovers escape
  `overflow: hidden/auto` containers (`<dialog>`, Popover API, `position: fixed`, or
  portals).
- **Motion:** 150–250ms for routine transitions; motion conveys state only; **no
  orchestrated page-load sequences** delaying entry into a task.
- **Permissions:** system fonts, familiar sans defaults, standard navigation (top bar +
  side nav, breadcrumbs, tabs, command palettes), and purposeful information density are
  virtues here — save delight for earned moments, not whole pages.
