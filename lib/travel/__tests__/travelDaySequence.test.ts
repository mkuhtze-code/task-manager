import { describe, expect, it } from 'vitest';
import { assessTravelDayWithMeetings, remainingMeetingMinutes } from '@/lib/travel/travelDaySequence';

describe('shared Travel day sequence', () => {
  it('keeps itinerary order and marks an unverified meeting transition honestly', () => {
    const result = assessTravelDayWithMeetings({
      dayStartMins: 8 * 60,
      dayEndMins: 18 * 60,
      baseDriveMins: 15,
      stops: [
        { id: 'site-a', durationMins: 45, driveMinsToNext: 20 },
        { id: 'site-b', fixedTime: '12:00', durationMins: 30, driveMinsToNext: 15 },
      ],
      meetings: [
        { id: 'meeting-1', startAt: '2026-12-05T10:30:00', durationMins: 45 },
      ],
    });
    expect(result.assessment.stops.map((stop) => stop.id)).toEqual(['site-a', 'meeting-1', 'site-b']);
    expect(result.meetings[0]).toMatchObject({
      id: 'meeting-1',
      status: 'unverifiable',
      latestDepartureMins: null,
    });
    expect(result.assessment.hardConflictIds).toEqual([]);
    expect(result.transitions).toHaveLength(3);
    expect(result.transitions[1]).toMatchObject({
      id: 'site-a->meeting-1',
      evidence: { status: 'unknown', source: 'unknown', durationMins: null },
      status: 'unverifiable',
    });
  });

  it('does not apply the base-to-first-stop route to a meeting inserted before that stop', () => {
    const result = assessTravelDayWithMeetings({
      dayStartMins: 8 * 60,
      dayEndMins: 18 * 60,
      baseDriveMins: 15,
      stops: [{ id: 'first-stop', fixedTime: '12:00', durationMins: 30, driveMinsToNext: null, sourceOrderIndex: 0 }],
      meetings: [{ id: 'morning-meeting', startAt: '2026-12-05T10:00:00', startTimeLocal: '10:00', durationMins: 45 }],
    });
    expect(result.assessment.stops.map((item) => item.id)).toEqual(['morning-meeting', 'first-stop']);
    expect(result.meetings[0].status).toBe('unverifiable');
    expect(result.assessment.totalKnownDriveMins).toBe(0);
    expect(result.assessment.unknownLegCount).toBe(2);
  });

  it('preserves known travel legs only while their original adjacent stops remain adjacent', () => {
    const result = assessTravelDayWithMeetings({
      dayStartMins: 8 * 60,
      dayEndMins: 18 * 60,
      baseDriveMins: 10,
      stops: [
        { id: 'first', durationMins: 30, driveMinsToNext: 25 },
        { id: 'second', fixedTime: '10:00', durationMins: 30, driveMinsToNext: null },
      ],
      meetings: [],
    });
    expect(result.assessment.stops[0].incomingDriveMins).toBe(10);
    expect(result.assessment.stops[1].incomingDriveMins).toBe(25);
    expect(result.assessment.totalKnownDriveMins).toBe(35);
  });

  it('does not reuse a saved route leg after view sorting breaks persisted adjacency', () => {
    const result = assessTravelDayWithMeetings({
      dayStartMins: 8 * 60,
      dayEndMins: 18 * 60,
      baseDriveMins: 10,
      stops: [
        { id: 'first', durationMins: 20, driveMinsToNext: 35, sourceOrderIndex: 0 },
        { id: 'third', durationMins: 20, driveMinsToNext: null, sourceOrderIndex: 2 },
        { id: 'second', durationMins: 20, driveMinsToNext: 15, sourceOrderIndex: 1 },
      ],
      meetings: [],
    });
    expect(result.assessment.stops.map((item) => item.incomingDriveMins)).toEqual([10, null, null]);
    expect(result.assessment.totalKnownDriveMins).toBe(10);
    expect(result.assessment.unknownLegCount).toBe(2);
  });

  it('uses an explicitly supplied workspace-local meeting clock instead of the server timezone', () => {
    const result = assessTravelDayWithMeetings({
      dayStartMins: 8 * 60, dayEndMins: 18 * 60, baseDriveMins: 0, stops: [],
      meetings: [{ id: 'local-meeting', startAt: '2026-12-05T20:00:00.000Z', startTimeLocal: '09:00', durationMins: 30 }],
    });
    expect(result.meetings[0].status).toBe('clear');
    expect(result.meetings[0].slackMins).toBe(60);
  });

  it('does not turn a missing meeting route into a zero-minute route or a hard conflict', () => {
    const result = assessTravelDayWithMeetings({
      dayStartMins: 9 * 60,
      dayEndMins: 17 * 60,
      baseDriveMins: null,
      stops: [],
      meetings: [{ id: 'meeting-1', startAt: '2026-12-05T22:00:00.000Z', durationMins: 60 }],
    });
    expect(result.meetings[0].status).toBe('unverifiable');
    expect(result.meetings[0].latestDepartureMins).toBeNull();
    expect(result.assessment.hardConflictIds).toEqual([]);
  });
});

describe('Travel day meeting occupancy', () => {
  it('counts only the remaining portion of an in-progress meeting today', () => {
    expect(remainingMeetingMinutes([
      { id: 'past', startAt: '2026-12-05T08:00:00', durationMins: 30 },
      { id: 'current', startAt: '2026-12-05T10:00:00', durationMins: 60 },
      { id: 'later', startAt: '2026-12-05T12:00:00', durationMins: 45 },
    ], 10 * 60 + 20, true)).toBe(85);
  });

  it('uses the workspace timezone when calculating the remaining portion of an in-progress meeting', () => {
    expect(remainingMeetingMinutes([
      { id: 'current', startAt: '2026-12-04T21:00:00.000Z', durationMins: 60 },
    ], 10 * 60 + 20, true, 'Pacific/Auckland')).toBe(40);
  });

  it('counts the full duration for a future selected day', () => {
    expect(remainingMeetingMinutes([
      { id: 'meeting', startAt: '2026-12-06T10:00:00', durationMins: 60 },
    ], 15 * 60, false)).toBe(60);
  });
});

it('does not treat an unanchored flexible stop as an immovable commitment before a meeting', () => {
  const result = assessTravelDayWithMeetings({
    dayStartMins: 9 * 60,
    dayEndMins: 17 * 60,
    baseDriveMins: 0,
    stops: [{ id: 'flex', durationMins: 120, driveMinsToNext: 20 }],
    meetings: [{ id: 'meeting', startAt: '2026-12-05T10:00:00', durationMins: 30 }],
  });
  expect(result.meetings[0].status).toBe('unverifiable');
  expect(result.assessment.hardConflictIds).toEqual([]);
});
