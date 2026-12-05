# Travel feasibility engine — next intelligence stage

## Purpose
The Travel movement lens needs to reason about the feasibility of a day sequence, not only total duration and pairwise fixed-time conflicts. This stage defines a deterministic assessment contract shared by Travel, Today, Meetings and Jobs.

## Rules
- The supplied sequence is authoritative; analysis never silently reorders stops.
- Each stop receives an explicit incoming drive estimate. A null estimate means unknown, not zero.
- A known arrival after a fixed appointment is a hard conflict.
- If an unknown route could affect arrival, the result is unverifiable, not a hard conflict.
- A fixed appointment re-establishes the clock for later stops. Earlier uncertainty must not contaminate later calculations.
- Slack is the difference between earliest known arrival and the fixed appointment.
- Latest departure is reported only when the incoming drive estimate is known.
- Projected end and day-end overrun are reported only when the complete path remains known.
- The helper is pure: no writes, route requests, geolocation requests or scheduling decisions.

## Integration contract
Callers must build one canonical ordered sequence from trip stops and linked commitments. Supply route estimates from the existing route provider/cache and preserve trip-local wall-clock values at the boundary. Do not synthesize route estimates from straight-line distance or assume a missing leg is zero.

## Validation
Regression coverage includes known slack, hard conflicts, unknown routes, recovery at a fixed-time anchor, day-end overrun and strict wall-clock parsing.
