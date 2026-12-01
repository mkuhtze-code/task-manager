# Dokkit CSS Cascade Audit

> **Superseded by CSS C0 (2026-11-22).** This document records the pre-C0 cascade audit and its historical findings. The legacy files listed below have been removed. The active stylesheet inventory, kill list, five-file import graph and current validation status are maintained in [`CSS_C0_INVENTORY.md`](CSS_C0_INVENTORY.md). The `audit:css-cascade` command now validates the C0 foundation rather than the retired legacy budgets.

## Purpose

The CSS migration has introduced a shared surface grammar, design tokens, surface primitives, and dedicated CSS for Today/Capture, Jobs/Meetings/Travel, desktop Settings, and the active-task player. The remaining risk is the legacy cascade: later rules and `!important` declarations can silently override the shared grammar.

This audit establishes a measurable guardrail before removing overrides. It does **not** mechanically delete declarations or claim that a high count is automatically a bug.

## Current baseline

The `npm run audit:css-cascade` command checks brace balance and prevents the `!important` count from increasing in the following files.

| File | Baseline ceiling |
| --- | ---: |
| `app/surface-system.css` | 792 |
| `app/ux-today-product.css` | 104 |
| `app/ux-act-product.css` | 5 |
| `app/ux-capture-proposals.css` | 2 |
| `app/desktop-settings.css` | 0 |
| `app/dokkit-player.css` | 0 |

These are ceilings copied from the current mainline, not acceptable end-state targets. The first two files contain the bulk of the remaining cascade debt. A future cleanup should reduce the budgets deliberately. The first consolidation has lowered `surface-system.css` from 792 to 788 `!important` occurrences. If a change genuinely needs a new `!important`, the PR must explain why and update the ceiling explicitly.

## Cleanup rules

1. Do not remove `!important` based only on text search. Check selector specificity, source order, media/theme scope, and the computed visual state it protects.
2. Move declarations to the owning surface or shared primitive before deleting the override that currently wins.
3. Keep sheet overlays, portal stacking, sticky headers/navigation, safe-area padding, responsive breakpoints, dark mode, and focus states as explicit regression checks.
4. Keep CSS-only changes separate from behavior changes. No event handlers, state transitions, capture parsing, or business logic should change in this pass.
5. Run the audit and both Vercel projects before merge.

## Implemented in this pass

- Added a repeatable cascade audit command.
- Added a hard ceiling against increasing `!important` counts in the six high-impact CSS files.
- Added brace-balance validation to catch a class of malformed CSS edits.
- Consolidated the shared navigation border/background values into the canonical base rule; retained distinct dark-theme, mobile, and desktop variants.
- Removed a repeated desktop `.meeting-row.pressure-now` declaration after verifying it duplicates the same selector, media scope, and values without any intervening equal-specificity override.
- Consolidated the duplicate `.context-line-link:focus-visible` rule while retaining its visible keyboard outline in the canonical Relationships section.
- Migrated the capture speech-status label from an undefined `--hairline` fallback and a redundant `--ink-soft` fallback to the established `--line` and `--ink-soft` semantic tokens. The capture proposal file remains at its existing `!important` ceiling of 2.
- Added `--focus-ring` as an alias to the existing theme-aware `--shadow-focus` token and migrated the Act capture input focus state to it. This supplies the token already consumed by Today CSS and removes a hard-coded focus colour from Act.
- Centralized the three fixed end-stop colors used by Today capacity gradients as `--steel-highlight`, `--hazard-highlight`, and `--danger-highlight` in `globals.css`. The values are unchanged; this is palette ownership, not a visual redesign. The existing `!important` count remains 104 for Today.
- Wired the audit into the existing production build chain, so the web and Capacitor-test builds execute it.

## Implemented in the brand-gradient consistency pass

- Added centrally owned `--dk-gradient-start` and `--dk-gradient-end` tokens for decorative brand gradients. Light mode preserves the existing orange-to-blue treatment; dark mode uses orange-to-deeper-orange so blue no longer competes as the default brand-gradient endpoint. Dedicated load/active-end tokens preserve the pre-existing mixed-colour endpoints in light mode instead of flattening those gradients.
- Migrated the decorative orange/blue accent rails, signature strokes, Today header rails, and depth-load accent to the shared gradient tokens. Explicitly split travel route markers remain two-colour because they encode distinct route states rather than a brand gradient.
- Kept capacity fit/tight/over gradients and their semantic end-stop tokens unchanged; this pass does not redefine status meaning.

## Implemented in the shared-row neutralization pass

- Removed the light- and dark-theme blue-tinted background fills from the active meeting row. The row now uses the shared neutral inset surface token, so the state is communicated without turning an entire row into a brand-colour band.
- Preserved the separate soon/open pressure rails, row structure, click targets, focus outline, and reduced-motion behavior. No meeting data, ordering, or interaction logic changed.

## Still to complete

- Continue consolidating `surface-system.css` authority, starting with the remaining mobile/desktop navigation variants and shared object rows.
- Reduce Today/Capture override count by moving declarations into their actual owning selectors, not by lowering specificity blindly.
- Continue removing literal colors and token fallbacks only when the replacement preserves contrast and theme behavior.
- Verify mobile and desktop, light and dark themes, keyboard focus, reduced motion, sheets/portals, and safe areas after each visual slice.
- Update this document with measured reductions as each slice lands.

## Universal object/header convergence pass

- Added shared object-row tokens for vertical/horizontal rhythm, title scale, and metadata scale.
- Aligned Today task rows, mobile Jobs rows, desktop Job cards, Meeting rows, and Trip rows to neutral surfaces, shared title/meta hierarchy, consistent hover/focus feedback, and matching spacing.
- Removed full-row brand-colour treatment from active Meeting/Trip rows; meaningful state remains available through their existing content/indicators.
- Normalised mobile surface title and context-line typography so Today remains the primary day cockpit without becoming a separate visual system.
- This is a convergence layer over legacy CSS, not the final cleanup. Next pass must delete contradictory duplicate selectors and move shared row/header ownership out of surface-specific overrides.
- Initial Vercel builds failed because the first compatibility bridge added 31 `!important` declarations, taking `app/surface-system.css` to 823 against the 792 ceiling. Removed that bridge; current branch count is 788. The shared normal-priority declarations remain, but some legacy important rules may still win, so visual convergence is not yet proven.
- Validation required: run CSS cascade audit, full regression suite, typecheck, production build; visually compare Today task rows with Jobs/Meetings/Travel in light/dark themes and mobile/desktop, including expanded/running/completed states.

## Surface-header source cleanup — 2026-10

- Removed five decorative `.surface-header::before` / `::after` rules and both `.surface-header-controls::after` gradient rails at source, rather than hiding them behind another selector.
- Removed six orange/blue gradient background declarations from actual `.surface-header` rules, including desktop and dark-theme variants. The canonical semantic `--paper` surface remains in force.
- Preserved responsive header padding, layout, sticky positioning, controls, safe-area behavior, and content hierarchy; this removes decorative colour treatment rather than changing header structure.
- Reduced `app/surface-system.css` from 788 to 782 `!important` occurrences while preserving balanced braces. No budget was raised.
- Next: source-migrate the remaining row-specific ornamental styling and conflicting row typography; validate real pages in mobile/desktop and light/dark before merging.

## Universal row accent cleanup — 2026-10

- Removed shared top rails and hover-gradient rails from job, meeting, travel, and desktop job rows at their source selectors.
- Removed the meeting blue edge stripe, travel blue/orange edge stripe, and alternating blue/orange job-card edge stripes, including desktop-specific reintroductions.
- Removed the travel row's bottom colour band and obsolete mobile positioning override. Kept the desktop travel navigation cue and travel start/end markers, which communicate route structure rather than decorate the row edge.
- Removed the legacy raised-card/shadow/lift treatment and orange hover border that conflicted with the shared flat object-row contract.
- Removed pressure-only orange inset rails, orange/radial row gradients, and oversized pressure title overrides. Priority remains expressed through semantic state/context rather than repainting or resizing the object.
- Removed duplicate title and digital-clock typography overrides so object titles and metadata can follow the shared token contract.
- CSS validation on the branch: 743 `!important` occurrences (down from 782; 39 fewer than the start of this pass), balanced braces. Full CI and both Vercel previews are required before merge; visual checks should compare task/job/meeting/travel rows across mobile/desktop and light/dark themes.


## Today surface convergence — 2026-10

- Removed the mobile-only raised, rounded task-list container so Today uses the same continuous neutral row field on mobile and desktop.
- Removed desktop-only rounded task cards and row gaps; task rows now retain the shared hairline divider and hover treatment across viewport sizes.
- Removed the overload-only tinted header repaint. Overload remains communicated through capacity/status information instead of recolouring the whole header surface.
- Replaced the desktop detail pane's vertical paper gradient with the canonical raised-paper surface token.
- This pass changes surface treatment only; task ordering, capacity calculations, selection, completion, and detail-pane interactions are untouched.
- Source validation: CSS braces balanced; Today `!important` count 104 (unchanged from 104); no new override declarations added.
- Visual verification is still required on the Vercel preview for mobile/desktop and light/dark themes, including empty lists, selected rows, overload state, and detail pane.


## Remove legacy Today header chrome — 2026-10

- Removed the obsolete `.today-header-card` visual block from `app/globals.css`; the current Today surface owns sticky positioning, spacing, neutral material, border, and shadow behavior in `app/ux-today-product.css`.
- Removed the old overload-specific background/border repaint and its separate dark-theme warm fill. Overload should be expressed through capacity/status content, not a full-header tint.
- Removed the dark-theme shadow/border override that could reintroduce chrome after the current Today surface reset it.
- Preserved Today header child layout and commitment styles; this is a CSS source-of-truth cleanup, not a behavior or data change.
- Validation: balanced CSS braces; global stylesheet `!important` count 2 → 2.
- Visual validation remains required on the preview in light/dark and mobile/desktop.


## Conflict-resolved neutral surface chrome — 2026-10

- Rebased the Jobs header and navigation cleanup conceptually onto current mainline rather than merging overlapping stale CSS snapshots.
- Removed Jobs-only header gradients, stripe/stamp, oversized title and orange kicker, plus desktop-only oversized header/kicker rules and the decorative status pulse dot.
- Removed gradient navigation rails and gradient selected-tab treatments; restored one shared neutral selected state with a restrained ink marker.
- Neutralized nav borders/shadows and Meetings/Travel section markers while retaining the solid primary add action.
- Validation on the combined source: CSS braces balanced; “!important” occurrences 678 (mainline baseline 743); CSS-only presentation changes.
- Automated source validation only. Browser-level visual verification across mobile/desktop and light/dark remains outstanding.

## Universal neutral-surface pass — 2026-10

- Removed the superseded legacy shared-header makeover layer and decorative pulse dot; retained the canonical header grammar.
- Removed decorative linear/radial gradient backgrounds from the shared surface stylesheet, including Today depth panels, workspace canvas, featured Meeting/Travel objects, and the featured Job card.
- Replaced Today load-capacity gradient with a solid steel fill; over-capacity remains a semantic danger state.
- Removed decorative workspace top rails, featured-card colour stripes/rings, desktop grid-paper texture, first-Job ornamentation, and staggered/oversized first-card treatments.
- Neutralized the Today dock pill and current-time marker; retained the solid primary add action and meaningful semantic state labels.
- Replaced orange navigation borders/inset rails with neutral borders and a soft neutral shadow; context-link hover uses an underline as well as ink colour.
- Removed obsolete mixed-gradient variables and stale selectors/comments.
- Source validation: `app/surface-system.css` gradient declarations 22 → 0; `!important` count 643 → 613; CSS braces balanced. Browser visual review across mobile/desktop and light/dark remains outstanding.


## Cross-surface gradient removal — 2026-10

- Extended the neutral-surface pass beyond the shared stylesheet to Today capacity fills, desktop Today empty-detail canvas, desktop context strip, Jobs/Meetings/Travel desktop headers, Today header, shared desktop header, task progress fills, the Patterns engine panel, and the welcome rail demo.
- Capacity load uses solid steel; tight and over-capacity states use solid hazard/danger fills. The accuracy gauge gradient and loading skeleton shimmer remain because they communicate data range/loading rather than brand decoration; the brief impact flash on the splash screen also remains as an animation effect.
- Validation across the audited files: shared surface stylesheet gradient declarations 22 → 0; Today product stylesheet 3 → 0; desktop header files 6 → 0; CSS brace balance verified for the audited files. `!important` count in `app/surface-system.css` 643 → 613.
- Browser visual inspection across mobile/desktop and light/dark themes remains required before this pass can be called visually complete.


## Shared object-row authority — 2026-10

- Removed the later desktop-only card geometry that made Meeting and Travel objects taller, rounded, and clipped despite the shared continuous-row contract.
- Removed the oversized desktop Job-card minimum heights and padding so desktop Jobs follow the same underlying object density instead of switching back to raised cards.
- Removed decorative blue chevron treatments from Travel rows; kept the actual route start/end markers and the existing meeting time-column layout.
- Replaced a high-priority legacy title rule with the canonical shared object-title tokens. Removed the Meeting/Travel title-size overrides so titles now follow the same scale/weight contract across Today, Jobs, Meetings, and Travel.
- No component markup, task data, ordering, actions, or navigation changed.
- Source validation: `app/surface-system.css` `!important` occurrences 613 → 586 (27 fewer); CSS brace delta 0; decorative Travel chevron selectors removed. The existing audit ceiling is unchanged.
- Remaining validation: full regression/typecheck/build and visual review of Today, Jobs, Meetings, and Travel in mobile/desktop and light/dark themes. Confirm long titles, expanded job details, route start/end markers, meeting time columns, focus rings, and safe-area behavior.


## Today contrast and Day Depth reset — 2026-10

- Replaced the stacked dark-blue, orange-accented Today banner treatments at their source with the canonical warm-paper/ink/steel surface. Removed the header's radial/linear gradients, coloured top edge, tinted glance tiles, and decorative pattern-card gradient; time and commitment markers remain functional and use neutral semantic tokens.
- Corrected low-contrast Today labels and captions by using the shared ink/soft-ink hierarchy. Task metadata remains explicitly dark enough in light mode; theme tokens drive the header's foreground and surface in dark mode.
- Restored a dedicated, visible **Day depth** control with an explicit expanded state, keyboard focus treatment, and a persistent controlled region. It is no longer buried inside the three-dot Tools menu.
- Made the reveal about learned evidence and action relevance rather than repeating the day summary: it compares planned duration with Dokkit's learned duration from measured examples and can surface up to three current tasks that fit the remaining window. Removed the repeated commitments recap from the reveal.
- Kept the insight grounded in existing deterministic pattern and day-fit data; no new model, external AI, task ordering, or scheduling behavior was introduced.
- Source checks: new canonical Today CSS tail has zero gradient declarations (the only gradient match in that section is explanatory comment text); CSS brace delta 0; shared surface-system.css important budget remains unchanged at 586.
- Validation still required: full test/typecheck/build, both Vercel previews, and browser review at mobile/desktop widths in light/dark themes. Specifically inspect 320–390px action fit, visible focus, contrast of every header label, pattern/no-pattern states, and long fit suggestions. No browser-level visual verification is claimed by this source pass.


## Shared contextual header identity — 2026-10

- Extracted the stable identity/status layer used by the desktop Jobs, Meetings, and Travel headers into one `SurfaceHeaderIdentity` component. Page-specific controls, filters, featured next items, and expanded context remain below it.
- Shared ink/paper/line styling is used across all three surfaces. Meetings and Travel now display their already-computed pulse metadata; Jobs uses its existing spotlight, attention, and completion signals without repeating the expanded work-context read.
- The Today header was not modified. It remains the benchmark and keeps its own day/time/timeline structure.
- This consolidates common identity markup rather than adding another page-header subsystem; no data queries, actions, or sorting behavior changed.
- Validation still required: full typecheck/build and responsive/light-dark browser review, especially long status text at 320–390px and whether contextual content crowds the shared identity.


## Canonical object presentation ownership — 2026-10

- Consolidated the replacement experience's common object title, glance, context and keyboard-focus rules into `app/experience-objects.css`.
- Centralized the shared title/meta/context type scale and responsive inline gap as scoped custom properties on `.experience-mobile-frame`.
- Reduced `experience-job-object.css`, `experience-meeting-object.css`, and `experience-travel-object.css` to composition and domain-specific details; removed their duplicate typography and focus definitions.
- Kept the task-specific completion/fit/detail geometry, the job state/evidence, meeting summary composition, and trip wrapper/delete separation distinct.
- No `!important` declarations added. The canonical pass does not claim legacy CSS debt is resolved or browser acceptance complete.


## Legacy object-style source migration — 2026-10

- Scoped legacy `surface-system.css` title, glance, context, and row-rhythm declarations to elements outside `.experience-mobile-frame`. The selectors continue styling existing legacy pages while no longer competing with canonical object landmarks inside the replacement mobile frame.
- Removed legacy `!important` typography/spacing/display precedence from canonical descendants by excluding them at the original selectors rather than adding another override layer.
- Restored wrapping for canonical meeting/trip glance content and let the shared context rule own canonical context typography and spacing.
- Added regression assertions to the existing canonical object visual-ownership test.
- This is a selector-ownership migration, not a blanket removal of legacy CSS. Existing non-canonical screens retain their prior styling. No data, engine, route, persistence, sorting, or action changes.
- Source validation must be followed by the canonical test, CSS cascade audit, focused object suites, typecheck, production build, and both Vercel previews. Browser-level mobile acceptance remains required.
