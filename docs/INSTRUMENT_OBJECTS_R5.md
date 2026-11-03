# Instrument Experience R5 — Shared Object Hierarchy

## Intent
Make the shared object stream read as a deliberate, information-bearing instrument: crisp identity, contained quantitative glance, and restrained context. This is a visual pass over the existing shared ObjectRow primitive, not a new task-management convention.

## Implementation boundary
- Style only non-bridge ObjectRow instances with the R5 surface, compact inset rail, and token-driven glance capsule.
- Keep legacy bridge layouts geometrically unchanged. They retain their existing task controls, drag affordances, and domain-specific interactions.
- Use the existing `--ins-*` token system; no new colors, fonts, or database fields.
- Preserve href navigation, row state attributes, object IDs, and the 44px leading/trailing target floor.
- Do not introduce sorting, filtering, status mutation, or new behavior on hover.
- At narrow widths, allow identity and glance to wrap rather than compressing or clipping the title.

## Visual rules
- The row surface is distinct from the page field but stays quiet; hover is a surface shift, not a color-only status cue.
- Active/live/running retain a steel edge as an additional cue. State continues to be represented by the row's existing domain content.
- Glance is tabular and contained in a small bordered capsule, so durations/counts scan as measurements rather than loose text.
- Context remains secondary and truncated, preserving the current row density.
- Focus remains clearly visible; reduced-motion settings continue to govern the shared transitions.

## Validation / acceptance
- Existing object primitive tests and full CI remain required.
- Verify representative non-bridge Job/Meeting/Trip rows and legacy TaskCard bridge rows at mobile and desktop widths.
- Check long names, absent context, large numeric glance values, active rows, keyboard focus, and 200% zoom.
- This phase does not resolve the known overlapping scroll regions; those remain separately tracked.

## Next migration step
R5 establishes a clearer shared scan grammar. Later phases can migrate an individual detail surface to DepthSheet only after its current controls, validation, confirmation, focus restoration, and route behavior have been mapped and regression-tested. No wholesale detail-page rewrite is authorized by this document.
