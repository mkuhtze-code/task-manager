# Experience reconstruction — canonical object grammar

**Status:** Canonical mobile object hierarchy consolidated across Today, Jobs, Meetings, and Travel; live visual/accessibility acceptance pending  
**Scope:** Responsive web at `/app`. Native Android and desktop adaptation remain deferred until mobile-web acceptance.

## Purpose

Every task, job, meeting, trip, and relevant commitment should retain one identity as the user moves between Today, Jobs, Meetings, and Travel. This document establishes the first concrete presentation contract using the existing task object. It does not create a new domain model.

## Object contract

A canonical object exposes the following stable landmarks:

1. **Identity** — the object's primary name, never replaced by a surface-specific duplicate.
2. **Summary** — the collapsed, glanceable representation.
3. **Context** — only the relationships and metadata that help explain the object in the current lens.
4. **Glance** — one concise temporal/progress read when the object has one.
5. **Detail** — progressive disclosure for supporting facts, notes, subtasks, and richer context.
6. **Actions** — existing primary and secondary operations, kept attached to the owning object.
7. **State** — a semantic state that is not communicated by colour alone.

For the task implementation these are exposed through `data-experience-object="task"`, `data-object-state`, `data-expanded`, and `data-experience-part` landmarks in `components/TaskCard.tsx`. The attributes are presentation hooks, not persisted state or engine inputs.

## Current slice

- Introduces a mobile-only task-object composition: quieter row separation, consistent summary hit-area geometry, a predictable indented detail region, and accessible action sizing.
- Uses the existing TaskCard and TaskDetailSheet behaviour; the canonical object continues to use the existing task ID and mutation callbacks.
- Leaves task ordering, fit classification, estimates, timer semantics, subtasks, job/location relationships, persistence, and completion logic unchanged.
- Loads object styles after the replacement mobile frame so ownership is explicit; does not add `!important` overrides or alter desktop styling.
- Adds a targeted regression test and includes it in build and CI chains.

## Jobs overview slice

- The Jobs overview now marks the existing job link as the canonical job object, with stable identity, open/complete state, client/location context, next-work glance, evidence summary, and empty state landmarks.
- The existing job ID and `/jobs/{id}` destination remain unchanged. The job's open/complete status continues to derive from its existing task collection; no new persisted job status is introduced.
- Mobile styling aligns job objects with the task-row grammar without changing desktop composition, job sorting, filtering, evidence aggregation, entitlements, or data fetching.
- A focused regression suite verifies identity/state/context, next-work glance, canonical route, and complete/empty states. It is included in build and CI.


## Meetings overview slice

- The existing meeting link is now rendered through a focused canonical meeting object, with stable meeting ID, semantic temporal state, conversation identity, time/action glance, source, and job/location context landmarks.
- The existing `meetings` row remains authoritative. The `/meetings/{id}` route, Outlook source marker, linked job route, open-action count, date/filter/search behavior, and existing meeting detail flows are preserved.
- Mobile-only styling aligns the meeting row with the task and job object grammar without changing desktop composition, scheduling, meeting actions, decisions, observations, participants, or persistence.
- Focused regression tests cover identity, state, time/action glance, source, relationship context, and canonical route. The suite runs in the build and CI chains.

## Travel overview slice

- The existing trip link now exposes the canonical trip identity, semantic movement state, date/stop glance, relative phase, and day-count context.
- Existing trip IDs and `/travel/{id}` routes remain authoritative. The delete action remains outside the navigation link and continues to use the existing confirmation and mutation path.
- Mobile-only styling aligns trip summaries with the task, job, and meeting object grammar. Trip classification, stop counts, date filtering, ordering, create flow, travel calculations, and persistence are unchanged.
- Focused regression tests cover identity, route, state, date/stop glance, duration context, and separation of navigation from deletion. The suite runs in build and CI.

## Universal canonical visual pass

- Shared ownership now lives in `app/experience-objects.css`: object title typography, glance metadata, context typography, focus-visible treatment, and shared responsive rhythm for meeting/trip summary lines.
- The Jobs, Meetings, and Travel object sheets now own only their composition and domain-specific information. They no longer independently define the same title, glance, context, or focus rules.
- The four object types share a common type scale and semantic token hooks while retaining their own structure: Today tasks keep completion/fit/detail controls; Jobs keep status and work evidence; Meetings keep time and relationship context; Trips keep date/stop context and a separate delete action.
- Shared row presentation uses neutral paper/ink/line tokens. State remains readable from text/content and is not dependent on decorative colour bands.
- This pass does not remove the broader legacy cascade wholesale. It establishes a single source of truth for the replacement experience's canonical object grammar before verified legacy selectors are retired.
- Validation must include the CSS cascade audit, focused object suites, typecheck, production build, and both Vercel projects. A green build is not visual acceptance.

## Boundaries

The object markup remains type-specific where meaning and actions differ. Keep the shared presentation contract in one stylesheet; do not reintroduce duplicate type/context/focus definitions in surface-specific files. Continue to use each entity's existing authoritative record and actions.

Do not silently cascade changes to related objects. Cross-lens navigation must preserve canonical IDs and originating context, and returning must restore the prior date/filter/search/scroll/open state where supported.

## Acceptance

### Source/CI

- Task object exposes stable identity/state/summary/detail landmarks.
- Expand and complete actions still call the existing callbacks.
- Build, typecheck, regression suites, CSS cascade audit, and both Vercel projects pass.

### Still requiring browser/device observation

- Compare the new task row and detail at 320–360 px and common mobile widths.
- Check dark theme, enlarged text, on-screen keyboard, keyboard-only use, touch targets, and reduced motion.
- Confirm active, overdue/over-estimate, due, uncertain-fit, empty-note, and multi-subtask states remain understandable.
- Validate a real task-to-job relationship and return-state restoration through the live app.

Green CI is necessary but does not constitute visual or WCAG 2.2 AA acceptance.


## Unified mobile filter and row grammar — 2026-10

- Jobs, Meetings and Travel now use the same `ExperienceFilterBar` and the same segmented-button treatment. Labels, counts and selected values remain lens-specific; control geometry, active contrast, touch height, horizontal overflow and tab semantics are shared.
- The Jobs, Meetings and Travel list fields share Today’s outer bounds, strong top rule, quiet row separators and a narrow left gutter. Live meetings and active trips use the same restrained steel cue as a running task; other states remain readable from their existing text and metadata.
- Legacy `surface-system.css` row/list rules are scoped away from descendants of the replacement mobile frame, so they no longer override the canonical mobile object composition with older `!important` declarations. The legacy presentation remains in place outside that frame.
- Existing filters, counts, search/date state, sectioning, record order, route IDs, create/delete actions and domain logic remain authoritative. This is a shared presentation and control pass, not a data-model change.
- Acceptance still requires visual inspection on a phone across narrow widths, dark mode, text scaling, keyboard overlap and reduced motion. Source tests and green builds are not a substitute for that review.

## Stage 6 close-out ownership — issue #357

**Status remains:** live visual/accessibility acceptance pending. The canonical source grammar is not proof of full relationship round-trips.

| Residual | Owner | Target date | Plan / acceptance | Tracking |
|---|---|---|---|---|
| 6.1–6.5 Return-state keys, Today→Job/Meeting, Travel detail return and no duplicate objects | @mkuhtze-code | 2026-11-08 | Extend existing surface-state hooks; test real router journeys and assert date/filter/search/scroll/open/expanded restoration plus stable canonical IDs | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| 6.6–6.7 State without colour, 320–360px scan, dark mode and large text | @mkuhtze-code | 2026-11-08 | Record mobile browser/device screenshots and keyboard/focus/reduced-motion checks | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| 6.8 Stage 6 exit record and source/CI checks | @mkuhtze-code | 2026-11-08 | Update the Stage 6 exit doc and this grammar acceptance record only after evidence is linked | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |

This block assigns the remaining work; it does not mark Stage 6 complete. Stage 7 remains on hold until issue #357 is closed or every remaining residual has its own dated tracking issue.
