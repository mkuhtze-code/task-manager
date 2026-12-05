/**
 * Shared, deterministic transition assessment for ordered commitments.
 *
 * A transition is the movement required between two commitments (or from a
 * day's base to its first commitment). Route evidence and schedule feasibility
 * are kept separate: unknown evidence never becomes a zero-minute journey.
 */

export type TransitionEndpointKind =
  | 'travel_stop'
  | 'meeting'
  | 'job'
  | 'task'
  | 'calendar'
  | 'base';

export type TransitionEvidenceSource =
  | 'saved_itinerary'
  | 'verified_provider'
  | 'manual'
  | 'unknown';

export type TransitionStatus = 'clear' | 'tight' | 'conflict' | 'unverifiable';

export type CommitmentTransitionInput = {
  id: string;
  kind: Exclude<TransitionEndpointKind, 'base'>;
  /** Local wall-clock minute for a fixed start; null means not time-anchored. */
  fixedStartMins: number | null;
  durationMins: number | null;
  /** Incoming movement estimate. Null means evidence is unavailable. */
  incomingTravelMins: number | null;
  evidenceSource?: Exclude<TransitionEvidenceSource, 'unknown'>;
};

export type CommitmentTransition = {
  id: string;
  from: { id: string; kind: TransitionEndpointKind };
  to: { id: string; kind: Exclude<TransitionEndpointKind, 'base'> };
  evidence: {
    status: 'known' | 'unknown';
    source: TransitionEvidenceSource;
    durationMins: number | null;
  };
  requiredMins: number | null;
  availableMins: number | null;
  slackMins: number | null;
  status: TransitionStatus;
};

/**
 * Assess incoming transitions without reordering or changing commitments.
 *
 * The first transition starts at the day's base/window opening. Later
 * transitions can be timed only when both adjacent commitments have fixed
 * starts. Flexible commitments remain in the sequence but do not receive
 * fabricated clock positions.
 */
export function assessCommitmentTransitions(args: {
  dayStartMins: number | null;
  items: CommitmentTransitionInput[];
  tightThresholdMins?: number;
}): CommitmentTransition[] {
  const threshold = Number.isFinite(args.tightThresholdMins)
    ? Math.max(0, args.tightThresholdMins ?? 15)
    : 15;

  return args.items.map((item, index) => {
    const previous = index > 0 ? args.items[index - 1] : null;
    const from = previous
      ? { id: previous.id, kind: previous.kind as TransitionEndpointKind }
      : { id: 'day-base', kind: 'base' as const };
    const rawTravel = item.incomingTravelMins;
    const known = typeof rawTravel === 'number' && Number.isFinite(rawTravel) && rawTravel >= 0;
    const travelMins = known ? Math.round(rawTravel) : null;
    // availableMins is measured from the previous commitment's end, so the
    // requirement here is movement only (not the previous commitment again).
    const requiredMins = known ? travelMins : null;

    let availableMins: number | null = null;
    if (item.fixedStartMins !== null && Number.isFinite(item.fixedStartMins)) {
      if (previous) {
        if (previous.fixedStartMins !== null && Number.isFinite(previous.fixedStartMins)) {
          const previousStart = previous.fixedStartMins;
          const previousDuration = typeof previous.durationMins === 'number' && Number.isFinite(previous.durationMins)
            ? Math.max(0, Math.round(previous.durationMins))
            : null;
          if (previousDuration !== null) {
            availableMins = item.fixedStartMins - (previousStart + previousDuration);
          }
        }
      } else if (typeof args.dayStartMins === 'number' && Number.isFinite(args.dayStartMins)) {
        availableMins = item.fixedStartMins - args.dayStartMins;
      }
    }

    const slackMins = requiredMins !== null && availableMins !== null
      ? availableMins - requiredMins
      : null;
    const status: TransitionStatus = !known || availableMins === null
      ? 'unverifiable'
      : slackMins! < 0
        ? 'conflict'
        : slackMins! <= threshold
          ? 'tight'
          : 'clear';

    return {
      id: previous ? `${previous.id}->${item.id}` : `day-base->${item.id}`,
      from,
      to: { id: item.id, kind: item.kind },
      evidence: {
        status: known ? 'known' : 'unknown',
        source: known ? (item.evidenceSource ?? 'saved_itinerary') : 'unknown',
        durationMins: travelMins,
      },
      requiredMins,
      availableMins,
      slackMins,
      status,
    };
  });
}
