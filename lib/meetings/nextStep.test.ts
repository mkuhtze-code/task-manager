import { describe, expect, it } from 'vitest';
import { commitmentShape, deriveNextStep } from '@/lib/meetings/nextStep';

const now = new Date('2026-12-14T10:00:00.000Z');

function at(day: number, hour: number, minute = 0): string {
  return new Date(2026, 11, day, hour, minute, 0).toISOString();
}

const base = {
  status: 'scheduled' as const,
  startTime: at(15, 9),
  durationMins: 45,
  now,
};

describe('the next-step rule', () => {
  it('reads a missing kind as a meeting', () => {
    expect(commitmentShape(null)).toBe('meeting');
    expect(commitmentShape(undefined)).toBe('meeting');
    expect(commitmentShape('meeting')).toBe('meeting');
    expect(commitmentShape('call')).toBe('meeting');
    expect(commitmentShape('appointment')).toBe('appointment');
    expect(commitmentShape('inspection')).toBe('appointment');
    expect(commitmentShape('booking')).toBe('appointment');
    expect(commitmentShape('event')).toBe('appointment');
    expect(commitmentShape('other')).toBe('appointment');
  });

  it('opens the brief for a meeting that has not ended', () => {
    const { step, detail } = deriveNextStep({ ...base, kind: 'meeting' });

    expect(step).toEqual({ label: 'Open brief', href: '#meeting-brief' });
    expect(detail).toBe('Time, place and job for this visit.');
  });

  it('offers notes when the brief already has time, place and job', () => {
    const before = deriveNextStep({ ...base, kind: 'meeting', briefComplete: true });
    expect(before.step).toEqual({ label: 'Add notes', href: '#meeting-observations' });
    expect(before.detail).not.toContain('Time, place and job');

    const during = deriveNextStep({
      ...base,
      kind: 'meeting',
      briefComplete: true,
      startTime: at(14, 9, 30),
    });
    expect(during.step).toEqual({ label: 'Add notes', href: '#meeting-observations' });
    expect(during.detail).toBe('Write what was said, then add actions.');
  });

  it('asks for notes and actions once the meeting has ended', () => {
    // The record ends at 10:00, the moment the rule reads the clock.
    const { step, detail } = deriveNextStep({
      ...base,
      kind: 'meeting',
      startTime: at(14, 9, 15),
    });

    expect(step).toEqual({
      label: 'Add notes and actions',
      href: '#meeting-observations',
    });
    expect(detail).toBe('Write what was said, then add actions.');
  });

  it('offers the done tap after an appointment', () => {
    const { step, detail } = deriveNextStep({
      ...base,
      kind: 'appointment',
      startTime: at(12, 15),
    });

    expect(step).toEqual({ label: 'Mark done', href: null });
    expect(detail).toBe('One tap when the visit is over.');
  });

  it('drops the done tap once a record is closed', () => {
    const appointment = deriveNextStep({
      ...base,
      kind: 'appointment',
      status: 'completed',
    });
    expect(appointment.step).toEqual({
      label: 'Add a note',
      href: '#meeting-observations',
    });
    expect(appointment.detail).toBe(
      'Marked done. Notes and actions can still be added.'
    );

    const meeting = deriveNextStep({
      ...base,
      kind: 'meeting',
      status: 'completed',
    });
    expect(meeting.step.label).toBe('Add notes and actions');
  });

  it('names a no-show instead of saying done', () => {
    const { step, detail } = deriveNextStep({
      ...base,
      kind: 'meeting',
      status: 'no_show',
    });

    expect(step.label).toBe('Add notes and actions');
    expect(detail).toBe('Not attended. Notes and actions can still be added.');
  });
});
