# Jobs Instrument R6 — Continuity Pulse

## Intent
Advance the Jobs lens from a generic summary into a precise orientation readout: what is active today, how much open work remains, and the current focus/attention signal. This is a small, mobile-first composition phase within the accepted target visual language: tactile paper/ink, measured technical detail, restrained hierarchy, and no dashboard-like card stack.

## Scope
- Re-label the Jobs pulse so its primary number has an explicit meaning: Active today, Open jobs, or No open work.
- Keep the value and supporting focus/attention/completed detail derived from the existing Jobs overview selectors.
- Keep the New job action entitlement-gated and preserve its callback.
- Tune the pulse's typography and divider as instrument detailing; keep the main Jobs identity dominant.
- Keep Meetings composition, list filters, date selection, ObjectRow adapters, routes, engine behavior, and data writes unchanged.

## Visual constraints
- No gradients, glass, soft floating cards, score language, color-only status, or extra dashboard tiles.
- The numeric readout uses tabular mono; its label is small but explicit.
- Long focus names wrap rather than clip; the narrow layout reduces measurement scale, not target size.
- The existing 44px action minimum and focus treatment remain intact.

## Acceptance
- Check mobile widths including 320/360/390px, desktop, keyboard focus, 200% zoom, and long spotlight job names.
- Verify active-today, open-only, and no-open-work states.
- Run the focused Jobs/Meetings instrument regression, typecheck, and production build.

## Next step
The Jobs continuity readout is a first composition pass. A later detail/depth migration must first map existing task actions, evidence, edit/delete confirmation, capture resolution, and focus/route return behavior. No broad Job detail rewrite is included here.
