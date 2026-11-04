# Today Unified Scroll — R10

## Design source

This phase continues the radical Today redesign from the user-supplied mobile visual reference and the previous design exploration. The reference is the target for page hierarchy and composition. Existing Today UI is not the baseline.

## Problem addressed

The mobile Today day instrument was mounted in the shared AppShell header while commitments and flexible work were mounted in the shell body. On mobile, the shell header and body had separate overflow regions. This created a page-break feeling: the day instrument and the rest of the day content did not behave as one continuous page, and scrolling could get trapped or feel discontinuous at the boundary.

## R10 change

- Today’s day instrument and its global settings entry are moved into the same main workspace flow as travel/offline banners and Today content.
- The Today-specific AppShell header is empty/hidden; other root lenses retain their existing header and behavior.
- The shell body is the sole vertical scroll container for Today on mobile, with touch momentum and dock-aware scroll padding.
- The fixed SystemDock remains outside the document flow and its safe-area/dock clearance remains respected.
- A source-level regression test guards the placement and scroll ownership.

## Behavior preserved

- TodayHeaderBridge remains the publisher of Today’s live header props.
- Capacity/fit engines, commitment sources, capture, date selection, task mutations, travel banner, offline state, and routing remain unchanged.
- No fixed or flexible item is re-scheduled by this layout work.
- Desktop behavior is unchanged.

## Acceptance

Automated checks: focused Today tests, typecheck, non-negotiables scan, and production build.

Manual device acceptance is required: on Android/mobile web, scroll from the top day instrument through the period segments, flexible-work rows, status/context surfaces, and bottom dock clearance without an internal scroll boundary or sudden page jump. Verify touch momentum, overscroll at top/bottom, 320–390px widths, safe areas, active timer/status chrome, keyboard focus, and open sheets. Compare the full page behavior—not just the first viewport—against the redesign goal.

A green CI run alone is not visual or device acceptance.
