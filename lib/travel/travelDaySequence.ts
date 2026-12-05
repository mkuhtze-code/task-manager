import { analyzeTravelDay, parseTravelClock, type TravelDayAssessment } from '@/lib/travel/travelFeasibility';
import { clockInTimeZone } from '@/lib/travel/travelTime';
import { assessCommitmentTransitions, type CommitmentTransition } from '@/lib/transitions/commitmentTransitions';

export type TravelDaySequenceStop = {
  id: string;
  fixedTime?: string | null;
  durationMins: number;
  driveMinsToNext: number | null;
  /** Position in the persisted itinerary before any view sorting. */
  sourceOrderIndex?: number;
};

export type TravelDaySequenceMeeting = {
  id: string;
  startAt: string | null;
  /** Workspace-local wall clock, supplied by the caller at the timezone boundary. */
  startTimeLocal?: string | null;
  durationMins?: number;
};

export type TravelDayMeetingAssessment = {
  id: string;
  status: 'clear' | 'tight' | 'conflict' | 'unverifiable';
  slackMins: number | null;
  latestDepartureMins: number | null;
};

/**
 * Merge existing itinerary stops with linked meetings without inventing order
 * or route evidence. The itinerary's stop order is immutable; timed meetings
 * are inserted before the next later fixed itinerary anchor. Any new
 * cross-surface transition is unknown until a real route estimate exists.
 */
export function assessTravelDayWithMeetings(args: {
  dayStartMins: number;
  dayEndMins: number;
  baseDriveMins: number | null;
  stops: TravelDaySequenceStop[];
  meetings: TravelDaySequenceMeeting[];
}): { assessment: TravelDayAssessment; meetings: TravelDayMeetingAssessment[]; transitions: CommitmentTransition[] } {
  type Item =
    | { kind: 'stop'; stop: TravelDaySequenceStop; originalIndex: number; fixedMins: number | null }
    | { kind: 'meeting'; meeting: TravelDaySequenceMeeting; fixedMins: number };
  const items: Item[] = args.stops.map((stop, originalIndex) => ({
    kind: 'stop',
    stop,
    originalIndex: stop.sourceOrderIndex ?? originalIndex,
    fixedMins: parseTravelClock(stop.fixedTime),
  }));

  const meetings: Array<{ kind: 'meeting'; meeting: TravelDaySequenceMeeting; fixedMins: number }> = [];
  for (const meeting of args.meetings) {
    const localMinutes = parseTravelClock(meeting.startTimeLocal);
    if (localMinutes !== null) {
      meetings.push({ kind: 'meeting', meeting, fixedMins: localMinutes });
      continue;
    }
    if (!meeting.startAt) continue;
    const instant = new Date(meeting.startAt);
    if (!Number.isFinite(instant.getTime())) continue;
    meetings.push({ kind: 'meeting', meeting, fixedMins: instant.getHours() * 60 + instant.getMinutes() });
  }
  meetings.sort((a, b) => a.fixedMins - b.fixedMins || a.meeting.id.localeCompare(b.meeting.id));

  for (const meeting of meetings) {
    const nextAnchor = items.findIndex((item) =>
      item.kind === 'stop' && item.fixedMins !== null && item.fixedMins > meeting.fixedMins
    );
    if (nextAnchor >= 0) items.splice(nextAnchor, 0, meeting);
    else items.push(meeting);
  }

  const sequence = items.map((item, index) => {
    let driveFromPreviousMins: number | null;
    if (item.kind === 'stop' && meetings.length > 0 && item.fixedMins === null) {
      // Flexible stops have no committed clock position. They must not create
      // false appointment conflicts merely because they appear earlier in the
      // itinerary list; their capacity cost is accounted for separately.
      driveFromPreviousMins = null;
    } else if (index === 0) {
      // The saved base leg describes the first persisted Travel stop, not a
      // chronologically earlier meeting inserted into the display sequence.
      // When there are no Travel stops, an explicitly supplied base leg may
      // still describe the first meeting. Explicit zero remains valid evidence.
      driveFromPreviousMins =
        item.kind === 'stop' || args.stops.length === 0
          ? args.baseDriveMins
          : null;
    } else {
      const previous = items[index - 1];
      driveFromPreviousMins =
        item.kind === 'stop' &&
        previous.kind === 'stop' &&
        (meetings.length === 0 || (previous.fixedMins !== null && item.fixedMins !== null)) &&
        item.originalIndex === previous.originalIndex + 1
          ? previous.stop.driveMinsToNext
          : null;
    }
    return {
      id: item.kind === 'stop' ? item.stop.id : item.meeting.id,
      kind: item.kind === 'stop' ? 'travel_stop' as const : 'meeting' as const,
      fixedTime: item.kind === 'stop'
        ? item.stop.fixedTime ?? null
        : `${String(Math.floor(item.fixedMins / 60)).padStart(2, '0')}:${String(item.fixedMins % 60).padStart(2, '0')}`,
      durationMins: item.kind === 'stop'
        ? meetings.length > 0 && item.fixedMins === null ? 0 : item.stop.durationMins
        : item.meeting.durationMins ?? 45,
      driveFromPreviousMins,
      incomingTravelMins: driveFromPreviousMins,
    };
  });

  const assessment = analyzeTravelDay({
    dayStartMins: args.dayStartMins,
    dayEndMins: args.dayEndMins,
    stops: sequence,
  });
  const byId = new Map(assessment.stops.map((stop) => [stop.id, stop]));
  const transitions = assessCommitmentTransitions({
    dayStartMins: args.dayStartMins,
    items: sequence.map((item) => ({
      id: item.id,
      kind: item.kind,
      fixedStartMins: parseTravelClock(item.fixedTime),
      durationMins: item.durationMins,
      incomingTravelMins: item.incomingTravelMins,
      evidenceSource: item.incomingTravelMins === null ? undefined : 'saved_itinerary' as const,
    })),
  });
  return {
    assessment,
    transitions,
    meetings: meetings.map(({ meeting }) => {
      const result = byId.get(meeting.id);
      const status: TravelDayMeetingAssessment['status'] =
        result && result.status !== 'flexible' ? result.status : 'unverifiable';
      return {
        id: meeting.id,
        status,
        slackMins: result?.slackMins ?? null,
        latestDepartureMins: result?.latestDepartureMins ?? null,
      };
    }),
  };
}

/** Remaining meeting occupancy for the selected Travel day, in local wall-clock minutes. */
export function remainingMeetingMinutes(
  meetings: TravelDaySequenceMeeting[],
  nowMinutes: number,
  isToday: boolean,
  timeZone?: string,
): number {
  return meetings.reduce((sum, meeting) => {
    const duration = Number.isFinite(meeting.durationMins) ? Math.max(0, meeting.durationMins ?? 45) : 45;
    if (!isToday || !meeting.startAt) return sum + duration;
    const start = new Date(meeting.startAt);
    if (!Number.isFinite(start.getTime())) return sum + duration;
    const zonedClock = timeZone ? clockInTimeZone(meeting.startAt, timeZone) : null;
    const startMins = zonedClock ? parseTravelClock(zonedClock) ?? start.getHours() * 60 + start.getMinutes() : start.getHours() * 60 + start.getMinutes();
    return sum + Math.max(0, startMins + duration - Math.max(nowMinutes, startMins));
  }, 0);
}
