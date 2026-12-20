import { describe, expect, it } from 'vitest';
import {
  deriveEventTravel,
  eventHasAddress,
  eventSpansMultipleDays,
  formatEventTravelLabel,
  shouldOfferMakeTrip,
} from '@/lib/mobility/eventTravel';
import { deriveTodayCapacity } from '@/lib/today/dayCapacity';

const OFFICE = { label: 'Office', lat: -33.86, lng: 151.2 };
const HOME = { label: 'Home', lat: -33.8, lng: 151.1 };

function event(overrides: Partial<Parameters<typeof deriveEventTravel>[0]['events'][number]> = {}) {
  return {
    source: 'meeting' as const,
    recordId: 'm1',
    title: 'Dentist',
    startAt: '2026-03-02T09:30:00.000Z',
    endAt: '2026-03-02T10:15:00.000Z',
    address: '1 Main Street',
    lat: -33.9,
    lng: 151.3,
    ...overrides,
  };
}

describe('event travel', () => {
  it('adds drive time, leave-by time, a block before the event and a block back home', () => {
    const [summary] = deriveEventTravel({
      events: [event()],
      origin: OFFICE,
      returnTo: HOME,
      routes: { 'meeting:m1': { outboundMins: 18, returnMins: 22 } },
    });

    expect(summary.driveMins).toBe(18);
    expect(summary.leaveByAt).toBe('2026-03-02T09:12:00.000Z');
    expect(summary.startPointMissing).toBe(false);
    expect(summary.outbound).toMatchObject({
      startAt: '2026-03-02T09:12:00.000Z',
      endAt: '2026-03-02T09:30:00.000Z',
      driveMins: 18,
      scheduled: true,
    });
    expect(summary.returnTrip).toMatchObject({
      startAt: '2026-03-02T10:15:00.000Z',
      endAt: '2026-03-02T10:37:00.000Z',
      driveMins: 22,
      title: 'Drive back home',
    });
  });

  it('adds the drive back only to the day\'s last event', () => {
    const [first, second] = deriveEventTravel({
      events: [
        event(),
        event({ recordId: 'm2', title: 'Second visit', startAt: '2026-03-02T14:00:00.000Z', endAt: '2026-03-02T15:00:00.000Z' }),
      ],
      origin: OFFICE,
      returnTo: HOME,
      routes: {
        'meeting:m1': { outboundMins: 18, returnMins: 22 },
        'meeting:m2': { outboundMins: 25, returnMins: 27 },
      },
    });
    expect(first.returnTrip).toBeNull();
    expect(second.returnTrip).toMatchObject({ driveMins: 27 });
  });

  it('shows the event travel line', () => {
    const [summary] = deriveEventTravel({
      events: [event()],
      origin: OFFICE,
      returnTo: HOME,
      routes: { 'meeting:m1': { outboundMins: 18, returnMins: 22 } },
    });
    expect(formatEventTravelLabel(summary)).toContain('18 min drive');
    expect(formatEventTravelLabel(summary)).toContain('Leave by');
  });

  it('shows a block without a time when no start point is available', () => {
    const [summary] = deriveEventTravel({
      events: [event()],
      origin: null,
      returnTo: null,
      routes: { 'meeting:m1': { outboundMins: null, returnMins: null } },
    });

    expect(summary.startPointMissing).toBe(true);
    expect(summary.driveMins).toBeNull();
    expect(summary.leaveByAt).toBeNull();
    expect(summary.outbound).toMatchObject({
      startAt: null,
      scheduled: false,
      detail: 'Start point is missing',
    });
    expect(formatEventTravelLabel(summary)).toBe('Start point is missing');
  });

  it('does not add a return block when there is no return base or the event is at that base', () => {
    const noReturn = deriveEventTravel({
      events: [event()],
      origin: OFFICE,
      returnTo: null,
      routes: { 'meeting:m1': { outboundMins: 18, returnMins: 22 } },
    });
    expect(noReturn[0].returnTrip).toBeNull();

    const samePlace = deriveEventTravel({
      events: [event()],
      origin: OFFICE,
      returnTo: HOME,
      routes: { 'meeting:m1': { outboundMins: 18, returnMins: 0 } },
    });
    expect(samePlace[0].returnTrip).toBeNull();

    const linked = deriveEventTravel({
      events: [event({ linkedToTrip: true })],
      origin: OFFICE,
      returnTo: HOME,
      routes: { 'meeting:m1': { outboundMins: 18, returnMins: 22 } },
    });
    expect(linked[0].returnTrip).toBeNull();
  });

  it('attaches nothing to an event without an address or time range', () => {
    expect(eventHasAddress({ address: null, lat: null, lng: null })).toBe(false);
    expect(deriveEventTravel({
      events: [event({ address: null, lat: null, lng: null })],
      origin: OFFICE,
      returnTo: HOME,
    })).toEqual([]);
    expect(deriveEventTravel({
      events: [event({ startAt: 'not a date', endAt: '2026-03-02T10:15:00.000Z' })],
      origin: OFFICE,
      returnTo: HOME,
    })).toEqual([]);
  });

  it('reserves the drive on the day plan so other work cannot be scheduled over it', () => {
    const now = new Date(2026, 2, 2, 8, 0, 0, 0);
    const base = deriveTodayCapacity({
      tasks: [], meetings: [], calendarEvents: [], now,
      workDays: [now.getDay()], workStart: '09:00', workEnd: '17:00',
    });
    const withDrive = deriveTodayCapacity({
      tasks: [], meetings: [], calendarEvents: [], now,
      workDays: [now.getDay()], workStart: '09:00', workEnd: '17:00',
      extraCommitments: [{
        start: new Date(2026, 2, 2, 9, 12, 0, 0),
        end: new Date(2026, 2, 2, 9, 30, 0, 0),
      }],
    });
    expect(base.availability.availableMinutes - withDrive.availability.availableMinutes).toBe(18);
    expect(withDrive.dayCommitments.some((item) => item.start.getHours() === 9 && item.start.getMinutes() === 12)).toBe(true);
  });

  it('offers make a trip only for multi-day or several-stop events', () => {
    expect(shouldOfferMakeTrip({ startAt: '2026-03-02T09:00:00.000Z', endAt: '2026-03-02T10:00:00.000Z', sameDayStopCount: 1 })).toBe(false);
    expect(shouldOfferMakeTrip({ startAt: '2026-03-02T09:00:00.000Z', endAt: '2026-03-02T10:00:00.000Z', sameDayStopCount: 2 })).toBe(true);
    expect(eventSpansMultipleDays('2026-03-02T09:00:00.000Z', '2026-03-04T10:00:00.000Z')).toBe(true);
    expect(shouldOfferMakeTrip({ startAt: '2026-03-02T09:00:00.000Z', endAt: '2026-03-04T10:00:00.000Z', sameDayStopCount: 1 })).toBe(true);
  });
});
