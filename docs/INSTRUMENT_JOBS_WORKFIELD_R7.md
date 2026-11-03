# Jobs Work Field — R7

## Design authority

This phase continues the Dokkit full redesign explored in the November 3 design conversation. That conversation is the design scope; this document records the implementation contract so subsequent build phases can refer back to it.

The governing architecture is `docs/WHOLE_DAY_MODEL.md`: one system for a person's time, viewed through Today, Jobs, Meetings, and Travel. Today is the integrator; Jobs is the durable work projection.

## Intent

Replace the mobile Jobs overview's undifferentiated stream with a composed work field that makes the relationship between durable work and time visible at first glance. This is a structural composition change, not a pulse, label, or row polish pass.

## Composition

- **On the day / Time-connected work:** jobs already connected to the selected Today date by existing job scheduling or task temporal fields.
- **Continuing / Open work:** remaining non-complete jobs.
- **Closed out / Completed work:** completed jobs.
- Keep existing sort order inside each group.
- Each work object retains its canonical Job destination and existing ObjectRow semantics.
- The glance shows existing open-task count and existing Today task count; connected context displays only available client/location, next task, meeting/site-day, and file/photo evidence.
- No new aggregation, database field, persistence, engine, or automatic action is introduced.
- Existing filter, date selection, entitlement, create-job, route, return-state, and data-fetch behavior remains authoritative.
- The desktop Jobs composition is intentionally unchanged in this phase.

## Visual direction

Use the design exploration's instrument language: a deliberate field, clear section hierarchy, controlled typographic contrast, measured labels, and a restrained active edge. Do not convert the page into a stack of generic dashboard cards, soften it into cloud-like surfaces, or add decorative status color as the only signal.

## Accessibility and responsive acceptance

- Sections use named headings and object links retain accessible names.
- Focus remains visible through the existing ObjectRow focus grammar.
- Verify 320/360/390px, desktop, long job/task names, missing context/evidence, and 200% zoom.
- Confirm reduced-motion behavior is unchanged.
- Manually verify that Today-connected grouping is derived from the existing job/task date fields and does not write or mutate data.

## Validation

Focused Jobs tests, typecheck, non-negotiables scan, and production build must pass in CI. Device-level visual acceptance remains a human review requirement; CI does not establish it.

## Next phase boundary

This is the first Jobs composition phase. It does not claim that Meetings or Travel have been redesigned, nor that the entire four-lens redesign is complete. Subsequent phases must refer to the November 3 design exploration and `docs/WHOLE_DAY_MODEL.md`, then extend the same relational visual grammar to the next lens without flattening their domain-specific behavior.
