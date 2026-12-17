import { describe, expect, it } from 'vitest';
import {
  buildCommitmentPlan,
  commitmentKindLabel,
  commitmentPhase,
  normalizeCommitmentKind,
  type CommitmentPlan,
} from '@/lib/meetings/commitmentDetail';
import type { CommitmentDetails } from '@/lib/meetings/commitmentDetails';
import type { CommitmentKind } from '@/lib/meetingTypes';

const now = new Date(2026, 11, 14, 9, 0, 0);
const at = (hour: number, minute = 0) => new Date(2026, 11, 14, hour, minute, 0).toISOString();

function plan(overrides: Partial<Parameters<typeof buildCommitmentPlan>[0]> = {}): CommitmentPlan {
  return buildCommitmentPlan({
    kind: 'meeting',
    status: 'scheduled',
    startTime: at(9, 30),
    durationMins: 30,
    now,
    ...overrides,
  });
}

describe('kind copy and defaults', () => {
  const cases: Array<{
    kind: CommitmentKind;
    label: string;
    block: string;
    outcomeKicker: string;
    agenda: string;
    record: string;
    outcomes: string;
    people: string;
    capture: string;
    peopleInBlock: boolean;
    leadWith: 'decisions' | 'notes';
  }> = [
    {
      kind: 'appointment',
      label: 'Appointment',
      block: 'Visit',
      outcomeKicker: 'Outcome',
      agenda: 'Brief',
      record: 'Photos & notes',
      outcomes: 'Decisions & actions',
      people: 'People',
      capture: 'Add photo or note',
      peopleInBlock: false,
      leadWith: 'notes',
    },
    {
      kind: 'meeting',
      label: 'Meeting',
      block: 'Brief',
      outcomeKicker: 'Follow-through',
      agenda: 'Agenda',
      record: 'Notes & media',
      outcomes: 'Decisions & actions',
      people: 'Attendees',
      capture: 'Add notes',
      peopleInBlock: true,
      leadWith: 'decisions',
    },
    {
      kind: 'call',
      label: 'Call',
      block: 'Call',
      outcomeKicker: 'After the call',
      agenda: 'Agenda',
      record: 'Call notes',
      outcomes: 'Follow-ups',
      people: 'On the call',
      capture: 'Log what was said',
      peopleInBlock: true,
      leadWith: 'notes',
    },
    {
      kind: 'inspection',
      label: 'Inspection',
      block: 'Site',
      outcomeKicker: 'Findings',
      agenda: 'Brief',
      record: 'Findings & photos',
      outcomes: 'Actions',
      people: 'People',
      capture: 'Log finding',
      peopleInBlock: false,
      leadWith: 'notes',
    },
    {
      kind: 'event',
      label: 'Event',
      block: 'Event',
      outcomeKicker: 'Outcome',
      agenda: 'Brief',
      record: 'Notes & photos',
      outcomes: 'Decisions & actions',
      people: 'Who',
      capture: 'Add note or photo',
      peopleInBlock: true,
      leadWith: 'notes',
    },
    {
      kind: 'booking',
      label: 'Booking',
      block: 'Booking',
      outcomeKicker: 'Outcome',
      agenda: 'Brief',
      record: 'Notes & media',
      outcomes: 'Decisions & actions',
      people: 'People',
      capture: 'Add a note',
      peopleInBlock: false,
      leadWith: 'notes',
    },
    {
      kind: 'other',
      label: 'Commitment',
      block: 'Details',
      outcomeKicker: 'Outcome',
      agenda: 'Brief',
      record: 'Notes & media',
      outcomes: 'Decisions & actions',
      people: 'People',
      capture: 'Add a note',
      peopleInBlock: false,
      leadWith: 'notes',
    },
  ];

  for (const item of cases) {
    it(`${item.kind} has its own words, preview and tabs`, () => {
      const p = plan({ kind: item.kind });
      expect(p.kind).toBe(item.kind);
      expect(p.kindLabel).toBe(item.label);
      expect(p.kindBlockTitle).toBe(item.block);
      expect(p.outcomeKicker).toBe(item.outcomeKicker);
      expect(p.briefLabel).toBe(item.agenda);
      expect(p.agendaLabel).toBe(item.agenda);
      expect(p.recordLabel).toBe(item.record);
      expect(p.outcomesLabel).toBe(item.outcomes);
      expect(p.peopleLabel).toBe(item.people);
      expect(p.captureLabel).toBe(item.capture);
      expect(p.showPeopleInBlock).toBe(item.peopleInBlock);
      expect(p.leadWith).toBe(item.leadWith);
    });
  }

  it('keeps the brief agenda label precise while title-casing nothing else', () => {
    expect(plan({ kind: 'call' }).agendaLabel).toBe('Agenda');
    expect(plan({ kind: 'meeting' }).agendaLabel).toBe('Agenda');
    expect(plan({ kind: 'appointment' }).agendaLabel).toBe('Brief');
    expect(plan({ kind: 'inspection' }).agendaLabel).toBe('Brief');
    expect(plan({ kind: 'booking' }).agendaLabel).toBe('Brief');
    expect(plan({ kind: 'event' }).agendaLabel).toBe('Brief');
    expect(plan({ kind: 'other' }).agendaLabel).toBe('Brief');
  });

  it('normalises unknown kinds to meeting', () => {
    expect(normalizeCommitmentKind(null)).toBe('meeting');
    expect(normalizeCommitmentKind(undefined)).toBe('meeting');
    expect(normalizeCommitmentKind('not-a-kind')).toBe('meeting');
    expect(normalizeCommitmentKind('call')).toBe('call');
    expect(commitmentKindLabel('booking')).toBe('Booking');
    expect(commitmentKindLabel('other')).toBe('Commitment');
    expect(commitmentKindLabel('nonsense')).toBe('Meeting');
  });
});

describe('kind next steps and safe links', () => {
  const details: CommitmentDetails = { brief: 'Talk through the visit.' };
  const job = { locationText: '12 Milsom Street, Bath', lat: 51.38, lng: -2.36 };

  it('call opens join link, then phone, then edit', () => {
    expect(
      plan({ kind: 'call', details: { joinUrl: 'https://meet.example.com/room', phone: '07700 900123' } }).nextStep
    ).toEqual({
      primary: { kind: 'link', label: 'Join call', href: 'https://meet.example.com/room' },
      detail: 'Call details are ready.',
    });
    expect(plan({ kind: 'call', details: { phone: '07700 900123' } }).nextStep.primary).toEqual({
      kind: 'link',
      label: 'Call',
      href: 'tel:07700900123',
    });
    expect(plan({ kind: 'call' }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add call details' },
      detail: 'Add a number or join link.',
    });
  });

  it('appointment and inspection open directions when place is known', () => {
    const appointment = plan({ kind: 'appointment', ...job }).nextStep;
    expect(appointment.primary).toEqual({
      kind: 'link',
      label: 'Open directions',
      href: 'https://www.google.com/maps/dir/?api=1&destination=51.38%2C-2.36',
    });
    expect(appointment.detail).toBe('Where to go and when to arrive.');
    expect(plan({ kind: 'appointment' }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add location' },
      detail: 'Add where this visit takes place.',
    });
    expect(plan({ kind: 'inspection', ...job }).nextStep.primary).toMatchObject({
      kind: 'link',
      label: 'Open directions',
    });
    expect(plan({ kind: 'inspection' }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add site details' },
      detail: 'Add the site address.',
    });
  });

  it('booking prefers the booking link', () => {
    expect(
      plan({ kind: 'booking', details: { bookingUrl: 'https://book.example.com/1' } }).nextStep
    ).toEqual({
      primary: { kind: 'link', label: 'Open booking', href: 'https://book.example.com/1' },
      detail: 'The booking link is ready.',
    });
    expect(plan({ kind: 'booking' }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Edit booking' },
      detail: 'Reference, time and cost.',
    });
  });

  it('event opens directions or asks for the place', () => {
    expect(plan({ kind: 'event', ...job }).nextStep.primary).toMatchObject({
      kind: 'link',
      label: 'Open directions',
    });
    expect(plan({ kind: 'event' }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add place' },
      detail: 'Add where the event takes place.',
    });
  });

  it('meeting asks for people, then agenda, then notes', () => {
    expect(plan({ kind: 'meeting' }).nextStep).toEqual({
      primary: { kind: 'panel', label: 'Add people', panel: 'people' },
      detail: 'Name who will be there.',
    });
    expect(plan({ kind: 'meeting', participantCount: 2 }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add agenda' },
      detail: 'Write what you want to cover.',
    });
    expect(plan({ kind: 'meeting', participantCount: 2, details }).nextStep).toEqual({
      primary: { kind: 'capture', label: 'Add notes' },
      detail: 'People and agenda are ready.',
    });
  });

  it('other is ready only when place and brief are present', () => {
    expect(plan({ kind: 'other' }).nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add details' },
      detail: 'Add what you need to remember.',
    });
    expect(plan({ kind: 'other', ...job, details }).nextStep).toEqual({
      primary: { kind: 'capture', label: 'Add a note' },
      detail: 'The details are ready.',
    });
  });

  it('ignores unsafe links and goal-less phone text', () => {
    const unsafe = plan({
      kind: 'call',
      details: { joinUrl: 'javascript:alert(1)', phone: 'call me maybe' },
    });
    expect(unsafe.nextStep.primary).toEqual({ kind: 'edit', label: 'Add call details' });
    const unsafeBooking = plan({ kind: 'booking', details: { bookingUrl: 'data:text/html,hi' } });
    expect(unsafeBooking.nextStep.primary).toEqual({ kind: 'edit', label: 'Edit booking' });
  });
});

describe('clock states', () => {
  const base = { kind: 'call' as const, status: 'scheduled' as const, durationMins: 30 };

  it('reads upcoming state and tentative flag', () => {
    const p = plan({ ...base, startTime: at(9, 30) });
    expect(p.phase).toBe('upcoming');
    expect(p.stateLabel).toBe('In 30 min');
    expect(p.briefKicker).toBe('Call · In 30 min');
    expect(p.tentative).toBe(false);

    const tentative = plan({ ...base, status: 'tentative', startTime: at(9, 30) });
    expect(tentative.phase).toBe('upcoming');
    expect(tentative.tentative).toBe(true);
    expect(tentative.nextStep).toEqual({
      detail: 'This time is tentative. Confirm it or edit the time.',
      primary: { kind: 'edit', label: 'Confirm time' },
      secondary: undefined,
    });
  });

  it('reads happening now with minutes left', () => {
    const p = plan({ ...base, startTime: at(8, 50) });
    expect(p.phase).toBe('now');
    expect(p.stateLabel).toBe('Happening now · ends in 20 min');
    expect(p.tentative).toBe(false);
    expect(p.nextStep).toEqual({
      primary: { kind: 'capture', label: 'Log what was said' },
      detail: 'Write what was said.',
    });
    expect(plan({ ...base, kind: 'appointment', startTime: at(8, 50) }).nextStep).toEqual({
      primary: { kind: 'capture', label: 'Add photo or note' },
      detail: 'Capture what you see.',
    });
    expect(plan({ ...base, kind: 'inspection', startTime: at(8, 50) }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Log finding',
    });
    expect(plan({ ...base, kind: 'booking', startTime: at(8, 50) }).nextStep).toEqual({
      primary: { kind: 'done', label: 'Mark done' },
      secondary: { kind: 'capture', label: 'Add a note' },
      detail: 'Mark it done when it is used.',
    });
    expect(plan({ ...base, kind: 'meeting', startTime: at(8, 50) }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Log notes',
    });
    expect(plan({ ...base, kind: 'event', startTime: at(8, 50) }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Add note or photo',
    });
    expect(plan({ ...base, kind: 'other', startTime: at(8, 50) }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Add a note',
    });
  });

  it('reads ended records that are not closed', () => {
    const call = plan({ ...base, startTime: at(8, 0) });
    expect(call.phase).toBe('past');
    expect(call.stateLabel).toBe('Ended 30 min ago');
    expect(call.nextStep).toEqual({
      primary: { kind: 'capture', label: 'Log what was said' },
      secondary: { kind: 'done', label: 'Mark done' },
      detail: 'Write what was said.',
    });

    const appointment = plan({ ...base, kind: 'appointment', startTime: at(8, 0) });
    expect(appointment.phase).toBe('past');
    expect(appointment.nextStep).toEqual({
      primary: { kind: 'done', label: 'Mark done' },
      secondary: { kind: 'capture', label: 'Add a note' },
      detail: 'One tap when it is over.',
    });

    const meeting = plan({ ...base, kind: 'meeting', startTime: at(8, 0) });
    expect(meeting.nextStep).toEqual({
      primary: { kind: 'capture', label: 'Add notes and actions' },
      detail: 'Write what was said, then add actions.',
    });

    const inspection = plan({ ...base, kind: 'inspection', startTime: at(8, 0) });
    expect(inspection.nextStep).toEqual({
      primary: { kind: 'capture', label: 'Log finding' },
      secondary: { kind: 'done', label: 'Mark done' },
      detail: 'Add what you found.',
    });
  });

  it('reads done and no-show without offering another done', () => {
    const done = plan({ ...base, status: 'completed', startTime: at(8, 0) });
    expect(done.phase).toBe('done');
    expect(done.stateLabel).toBe('Done');
    expect(done.nextStep).toEqual({
      primary: { kind: 'capture', label: 'Add note or follow-up' },
      detail: 'Marked done. Notes and actions can still be added.',
    });
    expect(plan({ ...base, kind: 'meeting', status: 'completed' }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Add notes and actions',
    });
    expect(plan({ ...base, kind: 'inspection', status: 'completed' }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Add a finding',
    });
    expect(plan({ ...base, kind: 'appointment', status: 'completed' }).nextStep.primary).toEqual({
      kind: 'capture',
      label: 'Add a note',
    });

    const noShow = plan({ ...base, status: 'no_show', startTime: at(8, 0) });
    expect(noShow.phase).toBe('no_show');
    expect(noShow.stateLabel).toBe('No-show');
    expect(noShow.nextStep).toEqual({
      primary: { kind: 'capture', label: 'Add note or follow-up' },
      detail: 'Not attended. Notes and actions can still be added.',
    });
  });

  it('reads unscheduled and cancelled without inventing a time', () => {
    const unscheduled = plan({ ...base, startTime: null });
    expect(unscheduled.phase).toBe('unscheduled');
    expect(unscheduled.stateLabel).toBe('No fixed time');
    expect(unscheduled.nextStep).toEqual({
      primary: { kind: 'edit', label: 'Add a time' },
      detail: 'No fixed time is set.',
    });

    const cancelled = plan({ ...base, status: 'cancelled', startTime: at(9, 30) });
    expect(cancelled.phase).toBe('cancelled');
    expect(cancelled.stateLabel).toBe('Cancelled');
    expect(cancelled.tentative).toBe(false);
    expect(cancelled.nextStep).toEqual({
      primary: null,
      detail: 'This commitment was cancelled. You can still edit the record.',
    });

    expect(
      commitmentPhase({ status: 'tentative', startTime: null, durationMins: 30, now })
    ).toBe('unscheduled');
    expect(
      commitmentPhase({ status: 'scheduled', startTime: 'not-a-date', durationMins: 30, now })
    ).toBe('unscheduled');
  });
});

describe('tabs and preview order', () => {
  it('puts People first before call, meeting and event start', () => {
    for (const kind of ['call', 'meeting', 'event'] as const) {
      const p = plan({ kind });
      expect(p.tabOrder.map((tab) => tab.id)).toEqual(['people', 'record', 'outcomes', 'more']);
      expect(p.tabOrder[0].label).toBe(p.peopleLabel);
      expect(p.defaultTab).toBe('people');
    }
    const unscheduled = plan({ kind: 'call', startTime: null });
    expect(unscheduled.tabOrder[0].id).toBe('people');
    expect(unscheduled.defaultTab).toBe('people');
  });

  it('puts the record first once a call, meeting or event starts or ends', () => {
    for (const kind of ['call', 'meeting', 'event'] as const) {
      for (const input of [
        { kind, startTime: at(8, 50) },
        { kind, startTime: at(8, 0) },
        { kind, status: 'completed' as const },
        { kind, status: 'cancelled' as const },
      ]) {
        const p = plan(input);
        expect(p.tabOrder.map((tab) => tab.id)).toEqual(['record', 'outcomes', 'people', 'more']);
        expect(p.defaultTab).toBe('record');
      }
    }
  });

  it('keeps appointment, inspection, booking and other on record first', () => {
    for (const kind of ['appointment', 'inspection', 'booking', 'other'] as const) {
      const upcoming = plan({ kind });
      expect(upcoming.tabOrder.map((tab) => tab.id)).toEqual(['record', 'outcomes', 'people', 'more']);
      expect(upcoming.defaultTab).toBe('record');
    }
  });

  it('uses every kind-specific tab and outcome label', () => {
    expect(plan({ kind: 'call' }).tabOrder.map((t) => t.label)).toEqual([
      'On the call', 'Call notes', 'Follow-ups', 'More',
    ]);
    expect(plan({ kind: 'meeting' }).tabOrder.map((t) => t.label)).toEqual([
      'Attendees', 'Notes & media', 'Decisions & actions', 'More',
    ]);
    expect(plan({ kind: 'inspection' }).tabOrder.map((t) => t.label)).toEqual([
      'Findings & photos', 'Actions', 'People', 'More',
    ]);
    expect(plan({ kind: 'appointment' }).tabOrder.map((t) => t.label)).toEqual([
      'Photos & notes', 'Decisions & actions', 'People', 'More',
    ]);
    expect(plan({ kind: 'event' }).tabOrder.map((t) => t.label)).toEqual([
      'Who', 'Notes & photos', 'Decisions & actions', 'More',
    ]);
    expect(plan({ kind: 'booking' }).tabOrder.map((t) => t.label)).toEqual([
      'Notes & media', 'Decisions & actions', 'People', 'More',
    ]);
    expect(plan({ kind: 'other' }).tabOrder.map((t) => t.label)).toEqual([
      'Notes & media', 'Decisions & actions', 'People', 'More',
    ]);
  });
});
