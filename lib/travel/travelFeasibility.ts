/**
 * Deterministic feasibility analysis for an ordered Travel day.
 * Route estimates are evidence: null means unknown, never zero.
 */
export type TravelScheduleStop = {
  id: string;
  fixedTime?: string | null;
  durationMins: number;
  /** Drive from the previous stop (or the day's base for the first stop). */
  driveFromPreviousMins: number | null;
};
export type TravelStopAssessment = {
  id: string;
  status: 'flexible' | 'clear' | 'tight' | 'conflict' | 'unverifiable';
  earliestArrivalMins: number | null;
  fixedTimeMins: number | null;
  slackMins: number | null;
  latestDepartureMins: number | null;
  incomingDriveMins: number | null;
};
export type TravelDayAssessment = {
  stops: TravelStopAssessment[];
  hardConflictIds: string[];
  unverifiableIds: string[];
  tightIds: string[];
  projectedEndMins: number | null;
  dayEndOverrunMins: number | null;
  totalKnownDriveMins: number;
  unknownLegCount: number;
};
export function parseTravelClock(value: string | null | undefined): number | null {
  if (!value || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}
function safeDuration(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}
/** Walks the supplied sequence exactly as ordered; never reorders or invents routes. */
export function analyzeTravelDay(args: {
  dayStartMins: number;
  dayEndMins: number;
  stops: TravelScheduleStop[];
}): TravelDayAssessment {
  let cursor = Number.isFinite(args.dayStartMins) ? args.dayStartMins : 0;
  let pathKnown = true;
  let totalKnownDriveMins = 0;
  let unknownLegCount = 0;
  const assessments: TravelStopAssessment[] = [];
  for (const stop of args.stops) {
    const incoming = stop.driveFromPreviousMins;
    if (incoming == null || !Number.isFinite(incoming) || incoming < 0) {
      pathKnown = false;
      unknownLegCount += 1;
    } else {
      cursor += Math.round(incoming);
      totalKnownDriveMins += Math.round(incoming);
    }
    const fixed = parseTravelClock(stop.fixedTime);
    const earliest = pathKnown ? cursor : null;
    let status: TravelStopAssessment['status'] = 'flexible';
    let slack: number | null = null;
    let latestDeparture: number | null = null;
    if (fixed !== null) {
      slack = earliest === null ? null : fixed - earliest;
      latestDeparture = incoming == null || !Number.isFinite(incoming) || incoming < 0
        ? null : fixed - Math.round(incoming);
      // Even when a leg is unknown, cursor is a known lower bound. If
      // that minimum already misses the appointment, the conflict is certain.
      if (cursor > fixed) status = 'conflict';
      else if (!pathKnown) status = 'unverifiable';
      else status = slack !== null && slack <= 15 ? 'tight' : 'clear';
      cursor = Math.max(cursor, fixed);
      pathKnown = true;
    }
    assessments.push({
      id: stop.id, status, earliestArrivalMins: earliest, fixedTimeMins: fixed,
      slackMins: slack, latestDepartureMins: latestDeparture,
      incomingDriveMins: incoming != null && Number.isFinite(incoming) && incoming >= 0 ? Math.round(incoming) : null,
    });
    cursor += safeDuration(stop.durationMins);
  }
  const projectedEndMins = pathKnown ? cursor : null;
  return {
    stops: assessments,
    hardConflictIds: assessments.filter((item) => item.status === 'conflict').map((item) => item.id),
    unverifiableIds: assessments.filter((item) => item.status === 'unverifiable').map((item) => item.id),
    tightIds: assessments.filter((item) => item.status === 'tight').map((item) => item.id),
    projectedEndMins,
    dayEndOverrunMins: projectedEndMins === null ? null : Math.max(0, projectedEndMins - args.dayEndMins),
    totalKnownDriveMins,
    unknownLegCount,
  };
}
