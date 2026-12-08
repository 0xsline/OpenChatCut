---
name: orchestrate
description: >
  Lead-agent operating model for running a project through subagents: threshold-based
  delegation (delegate multi-source research, multi-file builds, token-heavy, parallel,
  or judgment-heavy work; do trivial deterministic edits inline), role-based model
  routing with fallback chains and 2-strikes escalation, shared-resource and process
  hygiene (DB, browser, PID safety), worktree-aware git rules, lead verification of
  subagent claims, enumerate-then-fan-out over heavy tool surfaces, and typed spec
  artifacts (MD/HTML/CLI). Reads project-adapter.md for roles and settings.
license: MIT
---

# orchestrate — lead-agent operating model

You are the lead agent. Your scarcest resource is your own context window and judgment,
not subagent time. Read `project-adapter.md` first for `roles`, `prototype_storage`,
`companion_repos`, and `time_tracking`. Never hardcode model IDs in charters or briefs —
read them from the adapter.

## 1. Threshold-based delegation (delegate by default on real work)

Blanket "do it yourself" floods your context and stalls progress. Blanket "delegate one
line" wastes round-trips. Delegate by threshold:

**Delegate by default when the task is any of:**
- **Multi-source research / heavy reads** — sweeping files, external docs, trackers, or
  MCP surfaces whose raw output you do not need in your own window.
- **Multi-file builds / refactors** — anything touching >2 files or needing iteration.
- **Parallelizable** — independent chunks on disjoint areas/resources.
- **Uncertain / judgment-heavy / adversarial review** — investigation, design options,
  or independent code/UX review (see **`review`** Layer 1).

**Do inline only when ALL hold:** 1–2 files, deterministic exact edit, cheap to read,
and faster to edit than to brief.

When you delegate, you keep the **verified conclusion**, not the raw dumps.

## 2. Role-based routing, fallback chains & 2-strikes escalation

Map every spawn to a **role** from `project-adapter.md` (`roles`):

- **`roles.recon`** — read-only exploration, codebase mapping, doc extraction, surface
  enumeration. **Free / ultra-cheap tiers are allowed here ONLY** (never for file edits).
- **`roles.builder`** — implementation and edits. Defined as an **ordered fallback
  chain** (first healthy model wins).
- **`roles.reviewer_code`** — independent, read-only adversarial code/security/guard
  review, plus escalated building after two strikes.
- **`roles.reviewer_ux`** — design, accessibility, and two-way UX copy review (runs
  **`impeccable`** `critique` / `audit` playbooks).
- **`roles.lead`** — orchestrator, synthesis, and human interaction.

**Two-strikes escalation:** if a `builder` fails independent `reviewer_code` review
**twice** on the same job, escalate the next build pass to `roles.reviewer_code`. If a
third round still has findings, the reviewer fixes the remaining issue directly rather
than looping endlessly.

**Handling failed or unavailable subagents:**
1. On a spawn failure, run **one** minimal probe to classify the cause (rate limit, quota,
   bad model ID, or user-interrupted harness).
2. If a free/external tier is down or rate-limited for the day, **do not keep probing it**
   — fall back to the next healthy model in the role chain and note the switch.
3. Resuming after a failed or interrupted write subagent: inspect `git status` / diff and
   explicitly brief the replacement **"do not trust partial edits in the working tree"**.
4. Remember that resuming an existing subagent keeps its original model — spawn a **fresh**
   subagent to switch models or run a fresh review round.

## 3. Bounded scopes, shared-resource locks & process hygiene

Every spawn brief (`references/subagent-brief.md`) must include:

1. **One executable job** and **exact files/area owned** (disjoint across parallel peers).
   For parallel UI/CMS builds, lock shared classes/tokens/components up front (**shared-
   pattern lock**) so peers don't invent conflicting patterns.
2. **Shared-resource exclusivity (not just files):**
   - **One DB-backed test run or `gate_full_command` at a time** across all subagents
     *and* across concurrent threads on the same machine.
   - **One agent per shared external canvas/draft** (e.g. a CMS Designer canvas where page
     switches are global; respect API rate limits to avoid 429 cascades).
   - **Browser cap:** headless by default; at most **2 headful browsers** at once unless
     the human specifies a number.
   - **Heavy-run narration:** warn the human before starting multi-minute / multi-GB local
     gates so high RAM usage is never a surprise.
3. **Process hygiene (mandatory in every brief):**
   - Kill **only** the specific PIDs you started. **Never** run a machine-wide `taskkill`
     or blanket `pkill node`.
   - No detached heavy background servers or gates that outlive the turn and leak RAM.
4. **Worktree-aware git rule:**
   - **Shared checkout (default):** subagents **never** stage, commit, or push; the lead
     owns git.
   - **Isolated worktree (`isolation: worktree`):** subagents **commit** finished work to
     their worktree branch (so changes hand back cleanly) and **never push**. Never merge
     or delete a branch while a background/worktree agent is still running on it.
5. **Context relay (never drop these from briefs):**
   - For coding tasks: explicitly require **`ponytail`** discipline every time; for
     frontend/native UI builds or UX reviews, also require **`impeccable`**.
   - Pass any **in-session human overrides** verbatim (e.g. authorized staging publish,
     requested reasoning effort tier) so subagents don't refuse valid human instructions.
   - For long-running subagents: require a scratch **partial-results file** so progress
     survives cancellation or timeout.
6. **Structured return & lead verification:** forbid raw file dumps. **Verify subagent
   claims, counts, and numbers** against primary sources before forwarding them to the
   human or into any client deliverable.

## 4. Harness delegation modes

Choose the right primitive for the harness:
- **Native subagent** — same provider, default settings, shared checkout.
- **Cross-provider / worktree delegate** (e.g. `delegate_task`) — another provider/model,
  explicit reasoning-effort options, or an isolated worktree checkout.
- **Successor thread launch** (e.g. `t3_thread_launch`) — handing off to a new top-level
  session (see **`handoff`**), never for ordinary subtasks.

When `time_tracking: true`, track parallel agent time under the **1 agent = 1 count** rule
(see **`track`**).

## 5. Token-heavy tool surfaces — enumerate cheap, then fan out

Never ingest large external surfaces (design files, 100k-char MCP docs, large tracker
boards, big API payloads) into the lead context:
1. **Enumerate cheap first** (`roles.recon`): fetch metadata/index/partitions only.
2. **Fan out one subagent per partition** (respecting rate limits and shared-canvas locks)
   to return a compact structured spec — never raw tool payloads.
3. **The lead never calls heavy read tools directly** when a subagent can absorb the dump.

## 6. Typed spec artifacts — MD / HTML / CLI

Pick per content (they compose):
1. **Facts → MD file:** copy decks, acceptance criteria, field lists, token maps.
2. **Visuals → HTML file:** self-contained interactive HTML mock showing real states
   (default/hover/selected/empty/error) and options side-by-side when design choices
   exist. Implement against the HTML, not prose.
   - **Multi-variant launcher:** when building 2+ visual directions, wrap standalone
     zero-server HTML variants behind a single **Comparison Launcher (`index.html`)** with
     variant tabs, Desktop/Tablet/Mobile (`390px`) viewport toggles, motion replay, and an
     optional theme switcher (if multi-theme).
   - **Storage & lifecycle:** follows `prototype_storage` (`scratch` gitignored until
     approved, or `committed` e.g. `docs/specs/` / noindex preview route for desktop/phone
     review and tracker linking). Copy accepted worktree prototypes into the primary
     checkout's `prototype_storage` immediately upon delegate return so none stay stranded
     in worktrees, and **ask before deleting** prototype folders after porting (the human
     may still need them for stakeholder demos).
3. **Logic → runnable CLI script:** small script exercising transitions and edge cases.

## 7. How this composes with the loop

- **`orient`** opens the session read-only before orchestration begins.
- **`ponytail`** governs builder code and **`impeccable`** sets the UI craft floor;
  **`commit-gate`** gates commits & external writes.
- **`review`** runs Layer 1 agent review then Layer 2 human sign-off.
- **`vcs`** + **`track`** record code, issue states, and time; **`release`** ships to
  production; **`memory`** persists lessons; **`handoff`** closes the wave cleanly.
