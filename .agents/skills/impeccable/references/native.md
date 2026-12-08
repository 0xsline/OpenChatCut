# Native platforms: iOS, Android, native `audit` & native `adapt`

<!-- Derived and condensed from pbakaus/impeccable (skill-v4.12.1) ios.md, android.md, audit.native.md & adapt.native.md (with MIT attribution to ehmo/platform-design-skills), Apache-2.0. -->

Load this reference whenever `PRODUCT.md` sets `## Platform` to `ios`, `android`, or
`adaptive` (SwiftUI, UIKit, Jetpack Compose, Android Views, React Native, Expo, Flutter).
On native, platform guidelines govern structure, navigation, and interaction in **every**
visitor mode; brand expresses through tint/color roles, type accents, motion, and content.

---

## 1. iOS & iPadOS (Apple HIG)

- **The iOS slop test:** would a fluent iPhone user trust this app or pause at off-spec
  controls? Tell: "ported from a website" — custom nav bars, broken edge-swipe back,
  web-shaped buttons, hover-dependent affordances.
- **Layout & navigation:** respect safe-area insets (notch, Dynamic Island, home
  indicator, rounded corners). Tab bar for 2–5 top-level sections (*sections, never
  actions*), navigation stack for hierarchy, sheet for self-contained sub-tasks. **Never
  disable or overlay left-edge swipe back.** Large titles on top-level screens collapsing
  inline on scroll; deep detail screens stay inline.
- **Touch targets:** **44×44 pt minimum** with breathing room between adjacent controls.
- **Typography:** **Dynamic Type** system text styles (Large Title through Caption; 11 pt
  floor, Body 17 pt) — no hard-coded point sizes. San Francisco (`SF Pro` / `SF Compact`)
  carries UI/body/controls; brand faces only in display moments.
- **Color & materials:** semantic system colors (`label`, `secondaryLabel`,
  `systemBackground`, `separator`, `tint`) so Dark Mode and Increased Contrast adapt
  automatically. One tint drives interactive elements. System materials for blur/bars — no
  hand-rolled glassmorphism.
- **Controls & icons:** native switches, segmented controls, pickers, action sheets,
  alerts, context menus, swipe actions, grouped/inset lists (not bespoke card stacks).
  **SF Symbols** for iconography (Dynamic Type-aware; never mix web icon packs). Honor
  sheet swipe-to-dismiss unless data loss requires a guard.
- **Motion:** system push/sheet/dismiss transitions; honor **Reduce Motion** (crossfade
  instead of parallax or large slides).
- **Verify:** capture from Simulator (`xcrun simctl io <UDID|booted> screenshot <path>`)
  and test Dark Mode (`xcrun simctl ui <UDID|booted> appearance dark`) + large Dynamic
  Type across every shipped device class (iPhone + iPad if supported). Note whether
  evidence came from Simulator or real hardware.

---

## 2. Android (Material Design 3)

- **The Android slop test:** tell is an iOS app wearing Android's skin — bottom-only nav
  copied from iPhone onto tablets, back arrows ignoring predictive Back, Cupertino
  switches/dialogs. *(Cross-platform Material apps shipping to iPhone still owe iOS its OS
  guarantees: safe areas, Reduce Motion, edge-swipe back.)*
- **Layout & navigation:** adaptive navigation — bottom Navigation Bar (3–5 destinations)
  on compact width; Navigation Rail or Drawer on expanded width. **Always honor system
  predictive Back** (never trap or hijack). Edge-to-edge with status bar, nav bar, cutout,
  and IME/keyboard window insets. Top app bar + at most **one FAB** for one primary action.
- **Touch targets:** **48×48 dp minimum** with at least 8 dp between targets.
- **Typography:** Material type scale roles (`Display`, `Headline`, `Title`, `Body`,
  `Label` × large/medium/small) in **`sp` units** (never fixed `px`). Roboto is the system
  baseline; theme brand faces through the scale while keeping controls legible.
- **Color & elevation:** Material color roles (`primary`, `on-primary`, `surface`,
  `surface-variant`, `secondary-container`, `outline`, `error`), first-class dark theme
  (never quick invert), **Dynamic Color (Material You)** on Android 12+ with static
  fallback, and **tonal elevation** rather than arbitrary drop shadows.
- **Components & motion:** Material buttons (filled/tonal/outlined/text), FAB, switches,
  chips, snackbars (for transient/actionable feedback, not toasts), bottom sheets,
  Material dialogs. Material motion patterns (container transform, shared-axis,
  fade-through); honor system Remove Animations with crossfade/cut.
- **Verify:** capture from emulator/device (`adb exec-out screencap -p > <path>`, using
  `-s <serial>` when multiple are attached); test dark mode (`adb shell cmd uimode night
  yes`) and font scale (`adb shell settings put system font_scale 1.3`, restoring both
  afterward) across phone + tablet classes. Note emulator vs hardware evidence.

---

## 3. Native `audit` (5 dimensions, 0–4 each = `/20`)

Audit directly from native source (SwiftUI / UIKit / Compose / RN / Flutter) — web DOM
detectors do not apply:

1. **Accessibility (VoiceOver / TalkBack):** missing labels/traits/roles/state
   announcements, broken focus/reading order, fixed sizes defeating Dynamic Type / `sp`
   scaling, touch targets <44 pt / <48 dp, Reduce Motion ignored, contrast failures in
   light or dark.
2. **Performance:** slow startup before first frame, unvirtualized long lists (missing
   `List` / `LazyColumn` / `FlatList` recycling), main-thread scroll/gesture jank on
   60/120 Hz, wasted re-renders/recompositions, uncached/oversized image decoding, bloated
   bundle/binary.
3. **Appearance & Theming:** raw hex instead of semantic system colors / Material roles,
   broken dark appearance, missing Dynamic Color fallback (Android), hand-rolled materials.
4. **Platform Conformance (CRITICAL):** broken edge-swipe/predictive Back, inset/notch/IME
   violations, off-platform navigation, web-shaped controls, mixed icon packs instead of
   SF Symbols / Material Symbols, system drift.
5. **Adaptivity:** stretched phone UI on tablets (ignoring size classes / window size
   classes), broken landscape or unwarranted orientation locks, keyboard/IME covering
   inputs, broken iPad Split View / Android multi-window, hinge-unaware foldables.

Report using the same `/20` score table, P0–P3 severity, and prioritized command list as
`references/critique-audit.md`, opening with a brutally honest **Platform Conformance
Verdict** (native app vs ported website).

---

## 4. Native `adapt`

- **Phone → Tablet:** restructure via **size classes (iOS) / window size classes
  (Android)**, never device-model checks or stretched phone layouts. Switch to sidebar /
  navigation rail / drawer, split view / master-detail, multi-column grids, popovers over
  sheets. Treat iPad Split View and Android multi-window as normal compact sizes.
- **Orientation & foldables:** restructure cleanly in landscape; react to hinge/posture on
  foldables (folded, unfolded, tabletop); lock orientation only when the task demands it.
- **iOS ↔ Android idiom translation** (translate idioms; never transplant controls):

| iOS | Android |
|---|---|
| Tab bar | Navigation bar / rail / drawer |
| Edge-swipe back, back chevron | Predictive Back gesture / button |
| Switch, segmented control, system pickers | Material switch, chips, Material pickers |
| Action sheet | Bottom sheet / Material dialog |
| SF Symbols, SF Pro, Dynamic Type | Material Symbols, Roboto, `sp` scaling |
| Semantic system colors, materials | Material color roles, tonal elevation |
| System push / sheet transitions | Container transform, shared-axis, fade-through |

- **Web → Native:** reconform, don't reflow — replace web nav, HTML controls, hover
  states, and `px` sizing with native idioms, then verify against the platform slop test.
