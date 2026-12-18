# CSS C0 — inventory and removal plan

**Baseline:** `main`, inspected 2026-11-22  
**Scope:** `app/layout.tsx` stylesheet imports and all CSS files under `app/`.  
**Purpose:** establish ownership before changing the cascade. This is an inventory, not approval to delete selectors blindly.

## Baseline counts

| Measure | Baseline |
|---|---:|
| Stylesheets imported directly by `app/layout.tsx` | 57 |
| CSS files under `app/` | 63 |
| CSS files outside `app/` | 2 component-local stylesheets at root C0 completion; Today board stylesheet later removed in PR #452 |
| `app/globals.css` | 166,433 bytes (170,267 bytes in GitHub tree metadata) |
| Root-layout CSS import order | 57 sequential imports: globals → UX → desktop → feature → experience → instrument; `instrument-system-dock.css` loaded last |

The root layout currently imports legacy/global styles first, then UX, desktop, surface, experience and instrument layers. The later instrument family therefore wins overlapping declarations by source order in many cases. This is a cascade-order dependency, not explicit ownership.

The repository also contains `docs/CSS_CASCADE_AUDIT.md` and `scripts/audit-css-cascade.mjs`. The existing audit history warns that globals contains broad legacy rules and that selector removal must be ownership-traced. Keep the audit script; update its assumptions only when the foundation is established.

## Root import graph (current order)

```text
./globals.css
./ux-design-tokens.css
./ux-grammar-foundation.css
./ux-today-calm.css
./ux-capture-proposals.css
./ux-cross-lens-identity.css
./dokkit-v4-foundation.css
./desktop-surface.css
./desktop-phase-2.css
./desktop-heart.css
./desktop-legacy.css
./desktop-complete.css
./desktop-jobs-convergence.css
./desktop-settings.css
./error-boundary.css
./dokkit-splash.css
./observation-layout-fix.css
./observation-capture.css
./dokkit-player.css
./job-mobile.css
./today-header.css
./ux-instrument.css
./ux-nav.css
./ux-surface-tabs.css
./ux-task-card.css
./ux-task-reveal.css
./ux-task-detail.css
./ux-desk-today.css
./ux-meetings.css
./ux-travel.css
./surface-system.css
./pill-reveal.css
./travel-aware.css
./ux-world-class-instrument.css
./ux-capture-paper.css
./ux-today-product.css
./ux-act-product.css
./ux-design-primitives.css
./ux-trip-design-parity.css
./phase-d-motion.css
./phase-f-wayfinding.css
./experience-frame.css
./experience-objects.css
./experience-job-object.css
./experience-meeting-object.css
./experience-travel-object.css
./experience-navigation.css
./instrument-tokens.css
./instrument-shell.css
./instrument-r4-layout.css
./instrument-objects.css
./instrument-today.css
./today-day-figure.css
./instrument-jobs-meetings.css
./instrument-travel.css
./instrument-nav.css
./instrument-system-dock.css
```

## Inventory by family

“Still needed” distinguishes the current visual implementation from the C0 target. “Merge” means preserve required structural behaviour in one of the six foundation files, then remove the source file. “Trace” means do not delete until selector usage and route ownership are verified.

### Globals and token foundations

| File | Role claimed / observed | Still needed? | Conflicts with | C0 disposition |
|---|---|---|---|---|
| `globals.css` | Global utilities, theme variables, component/page styles and legacy rules; 166 KB | Yes, but not as a monolith | Nearly every family; includes global and surface selectors | **Deleted in C0 batch 4** |
| `ux-design-tokens.css` | UX semantic token system | Tokens are needed; this namespace is not | `instrument-tokens.css`, globals semantic variables | **Deleted in C0 batch 4** |
| `ux-grammar-foundation.css` | UX grammar/base rules | Some baseline rules may be needed | globals, dokkit-v4-foundation, instrument shell | **Deleted in C0 batch 4** |
| `instrument-tokens.css` | Instrument-specific palette, type, spacing, z-index and motion tokens | Token values may be retained | UX and legacy token namespaces | **Deleted in C0 batch 4** |
| `dokkit-v4-foundation.css` | Versioned foundation/compatibility layer | No separate layer | globals, UX foundation, instrument foundation | **Deleted in C0 batch 4** |

### UX and polish layers

| File | Role claimed / observed | Still needed? | Conflicts with | C0 disposition |
|---|---|---|---|---|
| `ux-today-calm.css` | Small Today polish/override layer | No; its selectors duplicate existing surface-system rules | Today header/instrument and globals | **Deleted in C0 batch 1**; import removed |
| `ux-capture-proposals.css` | Capture proposal/review styling | Capture entry/review must remain usable | observation-capture, capture-paper, globals | **Deleted in C0 batch 4** |
| `ux-cross-lens-identity.css` | Shared identity treatment across lenses | No separate layer | surface-system, experience-frame | **Deleted in C0 batch 4** |
| `ux-instrument.css` | Instrument compatibility/override rules | No separate layer | instrument-shell, today-header, globals | **Deleted in C0 batch 4** |
| `ux-nav.css` | Old switcher/rail navigation; no markup references for its selectors. Capture entity chip rules are duplicated in other imported files. | No | instrument nav and duplicate capture chip rules | **Deleted in C0 batch 3** |
| `ux-surface-tabs.css` | Old `.surface-nav` / `.surface-tabs` navigation skin; live navigation markup uses `SystemDock` instead | No | `surface-system`, `phase-f-wayfinding`, `experience-navigation` | **Deleted in C0 batch 3** |
| `ux-task-card.css` | Task-card visual treatment | Task open/list layout must remain usable | surface-system, instrument-objects, globals | **Deleted in C0 batch 4** |
| `ux-task-reveal.css` | Task reveal/interaction polish | No separate layer | ux-task-card, ux-task-detail, surface-system | **Deleted in C0 batch 4** |
| `ux-task-detail.css` | Task detail presentation | Sheet/task detail must remain usable | globals, surface-system, instrument objects | **Deleted in C0 batch 4** |
| `ux-desk-today.css` | Desktop Today presentation | Desktop shell remains required; Today redesign is out of scope | desktop-complete, desktop-surface, instrument-today | **Deleted in C0 batch 4** |
| `ux-meetings.css` | Meetings surface presentation | Basic Meetings layout required | surface-system, experience objects, instrument-jobs-meetings | **Deleted in C0 batch 4** |
| `ux-travel.css` | Travel surface presentation | Basic Travel layout required | travel-aware, instrument-travel, surface-system | **Deleted in C0 batch 4** |
| `ux-world-class-instrument.css` | Later Today/instrument polish overrides | No separate layer | instrument-today, today-header, globals | **Deleted in C0 batch 4** |
| `ux-capture-paper.css` | Capture sheet visual layer | Capture entry must remain usable | ux-capture-proposals, observation-capture, globals | **Deleted in C0 batch 4** |
| `ux-today-product.css` | Today product/period styling | Minimal Today structure only | instrument-today, today-day-figure, today-header, globals | **Deleted in C0 batch 4** |
| `ux-act-product.css` | Action/task treatment | Minimal action controls required | task-card, task-detail, instrument-objects | **Deleted in C0 batch 4** |
| `ux-design-primitives.css` | Shared UX visual primitives | Minimal component primitives needed | globals, surface-system, instrument-objects | **Deleted in C0 batch 4** |
| `ux-trip-design-parity.css` | Travel parity overrides | Not as a separate parity layer in C0 | ux-travel, instrument-travel, travel-aware | **Deleted in C0 batch 4** |

### Desktop family

| File | Role claimed / observed | Still needed? | Conflicts with | C0 disposition |
|---|---|---|---|---|
| `desktop-surface.css` | Desktop shell/surface composition | Desktop navigation/layout required | desktop-complete, desktop-jobs-convergence, surface-system | **Deleted in C0 batch 4** |
| `desktop-phase-2.css` | Phased desktop refinement | No separate phase layer | desktop-complete, desktop-heart, desktop-surface | **Deleted in C0 batch 4** |
| `desktop-heart.css` | Desktop core styling | Some shell rules may be needed | desktop-complete, desktop-surface | **Deleted in C0 batch 4** |
| `desktop-legacy.css` | Explicitly transitional compatibility marker; file says it exists to prevent big-bang deletion | No; contained only a legacy marker | desktop-complete and all desktop layers | **Deleted in C0 batch 1**; import removed |
| `desktop-complete.css` | Current broad desktop completion layer | Desktop shell must remain usable | desktop-surface, desktop-jobs-convergence, desktop-settings, globals | **Deleted in C0 batch 4** |
| `desktop-jobs-convergence.css` | Desktop Jobs convergence overrides | Jobs layout must remain usable | desktop-complete, desktop-surface, surface-system | **Deleted in C0 batch 4** |
| `desktop-settings.css` | Desktop settings layout | Settings route remains reachable | desktop-complete, desktop-surface | **Deleted in C0 batch 4** |
| `ux-desk-today.css` | Listed above; desktop Today layer | Today redesign out of scope | desktop family and instrument Today | **Deleted in C0 batch 4** |

### Surface, experience and instrument families

| File | Role claimed / observed | Still needed? | Conflicts with | C0 disposition |
|---|---|---|---|---|
| `surface-system.css` | Shared Today/Jobs/Meetings/Travel surface grammar; 74,898 bytes | Some route structure may be needed | experience-objects, instrument-objects, UX surface styles, globals | **Deleted in C0 batch 4** |
| `experience-frame.css` | Experience/mobile frame layout | App shell and mobile frame required | instrument-shell, desktop-surface, globals | **Deleted in C0 batch 4** |
| `experience-objects.css` | Shared experience object styles | Basic task/job/meeting/travel rows/cards required | instrument-objects, surface-system, UX task-card | **Deleted in C0 batch 4** |
| `experience-job-object.css` | Job object styling | Job object must remain readable/openable | experience-objects, instrument-objects, surface-system | **Deleted in C0 batch 4** |
| `experience-meeting-object.css` | Meeting object styling | Meeting object must remain readable/openable | experience-objects, instrument-objects, surface-system | **Deleted in C0 batch 4** |
| `experience-travel-object.css` | Travel object styling | Travel object must remain readable/openable | experience-objects, instrument-travel, surface-system | **Deleted in C0 batch 4** |
| `experience-navigation.css` | Shared mobile navigation/frame styling; prior shell notes identify it as SurfaceNav authority | Navigation required; this is a likely current owner pending component trace | ux-nav, ux-surface-tabs, instrument-nav, globals | **Deleted in C0 batch 4** |
| `instrument-shell.css` | Scoped instrument shell sizing, safe areas and dock clearance | Yes, shell geometry is required | experience-frame and legacy shell rules | **Deleted in C0 batch 4** |
| `instrument-r4-layout.css` | Instrument width/clearance fixes | Some width/clearance rules may be required | instrument-shell, experience-frame, globals | **Deleted in C0 batch 4** |
| `instrument-objects.css` | Shared instrument object rows, focus and sizing | Minimal list/object structure required | experience-objects, surface-system, UX object styles | **Deleted in C0 batch 4** |
| `instrument-today.css` | Current Today instrument and period board; 93,956 bytes | Not as a C0 visual system; Today must still render structurally | today-header, surface-system, ux-today-product, today-day-figure | **Deleted in C0 batch 4** |
| `today-day-figure.css` | Today day figure/period-board structure | Minimal Today layout may need it | instrument-today, today-header, surface-system | **Deleted in C0 batch 4** |
| `instrument-jobs-meetings.css` | Jobs/Meetings instrument layout | Thin lens structure required | experience objects, surface-system, UX meetings | **Deleted in C0 batch 4** |
| `instrument-travel.css` | Travel instrument layout and day strip | Travel route/day strip may need essential structure | ux-travel, travel-aware, surface-system, experience travel object | **Deleted in C0 batch 4** |
| `instrument-nav.css` | Instrument navigation styling | One nav implementation required | experience-navigation, ux-nav, ux-surface-tabs | **Deleted in C0 batch 4** |
| `instrument-system-dock.css` | System dock positioning and bottom clearance | Capture/navigation entry points must remain reachable | experience-navigation, instrument-shell, globals | **Deleted in C0 batch 4** |

### Feature and support layers

| File | Role claimed / observed | Still needed? | Conflicts with | C0 disposition |
|---|---|---|---|---|
| `error-boundary.css` | Error boundary presentation | Error state must remain legible | globals only | **Deleted in C0 batch 4** |
| `dokkit-splash.css` | Splash/launch presentation | Splash remains mounted in root layout | globals and shell | **Deleted in C0 batch 4** |
| `observation-layout-fix.css` | Observation layout patch | No separate patch layer | observation-capture, globals | **Deleted in C0 batch 4** |
| `observation-capture.css` | Observation/capture support styling | Capture entry must remain usable | ux-capture-proposals, ux-capture-paper, globals | **Deleted in C0 batch 4** |
| `dokkit-player.css` | Persistent player styling | Player is a distinct persistent feature | shell/dock and globals | **Deleted in C0 batch 4** |
| `job-mobile.css` | Job mobile layout | Jobs route must not overflow | desktop Jobs, surface-system, experience objects | **Deleted in C0 batch 4** |
| `pill-reveal.css` | Reveal/secondary action interaction styling | Interaction remains; visual treatment not required | task-reveal, task-detail, globals | **Deleted in C0 batch 4** |
| `travel-aware.css` | Travel-aware context adjustments | Travel semantics are product logic; only CSS structure considered | ux-travel, instrument-travel, surface-system | **Deleted in C0 batch 4** |

## CSS files not directly imported by the root layout

The recursive repository tree also contains route/component-local stylesheets. These must be traced at their import sites before being classified as dead; their absence from the root import list does not mean they are unused.

| File | Initial classification |
|---|---|
| `app/analytics/patterns.css` | Route-local; preserve pending import/markup trace |
| `app/preferences/preferences.css` | Route-local; preserve pending import/markup trace |
| `app/travel/travel.css` | Route-local; preserve pending import/markup trace |
| `app/welcome/welcome.css` | Route-local; preserve pending import/markup trace |
| `app/today-day-header.css` | Not imported; duplicate Today day-header selectors already exist in imported `today-header.css` | **Deleted in C0 batch 4** |
| `app/ux-route-intent.css` | Not imported; its `task-travel-pref` / `task-travel-seg` selectors have no component markup references | **Deleted in C0 batch 2** |
| `components/instrument/CutLineBadge.css` | Component-local; trace import before deciding |
| `components/onboarding.css` | Component-local; imported only by `components/OnboardingScreen.tsx` |
| `components/today/today-period-board.css` | Component-local at root C0 completion; deleted in Today C0 follow-up PR #452 |

## Duplicate concepts and cascade debt

| Concept | Competing families/files | C0 ownership target |
|---|---|---|
| Tokens | globals, ux-design-tokens, instrument-tokens, dokkit-v4-foundation | One `tokens.css` namespace |
| App frame / safe areas | experience-frame, instrument-shell, instrument-r4-layout, desktop-surface, globals | One `shell.css` |
| Navigation / dock | ux-nav, ux-surface-tabs, experience-navigation, instrument-nav, instrument-system-dock, desktop-surface | One navigation owner in `shell.css` |
| Today header / capacity / period board | today-header, instrument-today, today-day-figure, ux-today-product, ux-today-calm, ux-world-class-instrument, globals | Minimal Today structure only in `surfaces.css`; no C0 visual redesign |
| Task/object card and row | ux-task-card, ux-task-detail, ux-task-reveal, ux-act-product, ux-design-primitives, experience-objects, instrument-objects, surface-system, globals | One structural object/card/list grammar in `components.css` |
| Sheets / modals / overlays | globals, ux-task-detail, ux-capture-paper, ux-capture-proposals, observation-capture, pill-reveal, instrument-system-dock | One structural sheet/modal grammar in `components.css`; one z-index scale |
| Desktop rail and surface layout | desktop-surface, desktop-phase-2, desktop-heart, desktop-complete, desktop-jobs-convergence, desktop-settings, desktop-legacy, ux-desk-today | Minimum shell geometry in `shell.css`; no duplicate desktop skin |
| Travel day/route strip | ux-travel, ux-trip-design-parity, travel-aware, instrument-travel, experience-travel-object | Minimum route-critical layout in `surfaces.css` |
| Motion | phase-d-motion, phase-f-wayfinding, globals, UX/instrument transitions | Reduced-motion baseline in `base.css`; no phase-specific layer |

## C0 execution log

### Batch 1 — safe transitional / duplicate removals

- Removed `desktop-legacy.css` (marker-only transitional file).
- Removed `ux-today-calm.css` (Today-only override selectors already represented in `surface-system.css`; no component markup references found).
- Removed both imports from `app/layout.tsx`.
- Root imports: **57 → 55**.
- CSS files under `app/`: **63 → 61**.
- No React, route, capture, capacity or data logic changed.

### Batch 2 — confirmed unimported dead files

- Deleted `app/today-day-header.css`; its day-header selectors are already represented by imported `today-header.css`.
- Deleted `app/ux-route-intent.css`; no import site or component markup references to its travel-preference selectors were found.
- Root imports remain **55**; CSS files under `app/`: **63 → 59**.

### Batch 3 — retired navigation skins

- Kept `SurfaceNav` routing/entitlement controller and its use from `SystemDock`.
- Removed old `ux-nav.css` switcher/rail styling; only overlapping Capture entity-chip selectors remained.
- Removed old `ux-surface-tabs.css`; no live JSX rendered its `.surface-nav` / `.surface-tabs` skin.
- Root imports: **55 → 53**; CSS files under `app/`: **59 → 57**.
- `SystemDock` remains the only mobile root navigation presentation. At this stage `experience-navigation.css` still contained non-navigation mobile header/layout rules; batch 4 later replaced its required shell/header/filter structure with the foundation and removed the old file.

## Target import graph

The C0 target is at most six root imports, with feature styles folded into their owning foundation files rather than imported as extra layers:

```text
app/tokens.css
app/reset/base.css
app/shell.css
app/components.css
app/surfaces.css
```

No UX, instrument, experience, desktop-phase, desktop-legacy or versioned phase stylesheet remains in the root import graph. If a feature-specific stylesheet cannot be folded without breaking a route, document the exception and keep the total at six or fewer.

## Execution guardrails

1. Trace each stylesheet's import sites and the selectors used by live markup before deletion.
2. Remove the explicitly transitional `desktop-legacy.css` layer; it contains only a marker and transitional commentary.
3. Do not retain an override-only file merely because it currently wins by import order.
4. Preserve route navigation, task detail/sheets, Capture entry, mobile width constraints, desktop rail and Travel's route/day strip.
5. Keep React, product logic, capture, capacity and data paths unchanged.
6. Expect an intentionally plain visual regression. Do not use C0 to introduce the next design system.
7. Validate typecheck, existing tests and production build. Browser/device visual verification remains a separate acceptance step.

**Status at inventory time:** inventory recorded before execution. The subsequent C0 execution log below supersedes this initial status.


### Batch 4 — replace the cascade with the foundation

- Replaced the 53-entry legacy root import stack with exactly five imports:
  1. `tokens.css`
  2. `reset/base.css`
  3. `shell.css`
  4. `components.css`
  5. `surfaces.css`
- Deleted the 53 superseded root stylesheets in one tree commit after confirming the new root layout had no remaining imports and no stylesheet-to-stylesheet imports existed.
- Replaced required shell, navigation, header, filter, sheet, list and lens-container structure with minimal rules in the five foundation files. Old phase-specific visual treatments and per-page chrome were intentionally not carried forward.
- The monolithic `globals.css`, large `instrument-today.css`, `surface-system.css`, and `today-header.css` are deleted, not retained as dormant files.
- The root cascade no longer contains UX, instrument, experience, desktop-phase, desktop-legacy, or versioned phase stylesheet names.
- Route-local CSS remains only for Analytics/Patterns, Preferences, Travel and Welcome. The Today period-board stylesheet was subsequently deleted in Today C0 follow-up PR #452; only `components/instrument/CutLineBadge.css` remains component-local.
- Inline style references in the affected shell, task, sheet, Travel, Preferences, Analytics, contact and admin components were normalized to the canonical token names. This changed presentation references only, not component behaviour or product logic.

## Current counts

| Measure | Baseline | C0 working tree |
|---|---:|---:|
| Root layout CSS imports | 57 | **5** |
| CSS files under `app/` | 63 | **9** |
| CSS files outside `app/` | 2 | **2** |
| Total CSS files in repository | 65 | **11** |
| `globals.css` | 166 KB | **Deleted** |

## Current root import graph

```text
app/tokens.css
app/reset/base.css
app/shell.css
app/components.css
app/surfaces.css
```

**Validation status:** source consolidation is in place. Typecheck passed on the first Vercel run. The first build stopped on two stale assertions in the rewritten CSS ownership test; those assertions have been corrected. The current Vercel run includes the dedicated `test:css-foundation` gate; route/sheet smoke checks remain required.
