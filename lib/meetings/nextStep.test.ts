import { describe, expect, it } from 'vitest';
import {
  commitmentIsClosed,
  commitmentIsOver,
  commitmentShape,
  deriveNextStep,
} from '@/lib/meetings/nextStep';

const now = new Date('2026-12-14T10:00:00.000Z');

function at(day: number, hour: number): string {
  return new Date(2026, 11, day, hour, 0, 0).toISOString();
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

  it('treats completed and no-show as closed, and never cancels a shape', () => {
    expect(commitmentIsClosed('completed')).toBe(true);
    expect(commitmentIsClosed('no_show')).toBe(true);
    expect(commitmentIsClosed('scheduled')).toBe(false);
    expect(commitmentIsClosed(null)).toBe(false);
  });

  it('treats a record as over at its end, not at its start', () => {
    expect(
      commitmentIsOver({ ...base, startTime: at(14, 9), durationMins: 45 })
    ).toBe(true);
    expect(
      commitmentIsOver({ ...base, startTime: at(15, 9), durationMins: 45 })
    ).toBe(false);
    expect(
      commitmentIsOver({
        ...base,
        startTime: null,
        durationMins: 0,
      })
    ).toBe(false);
    expect(
      commitmentIsOver({ ...base, status: 'completed', startTime: at(15, 9) })
    ).toBe(true);
  });

  it('opens the brief for a meeting that has not ended', () => {
    const { step, detail } = deriveNextStep({
      ...base,
      kind: 'meeting',
    });

    expect(step).toEqual({
      label: 'Open brief',
      href: '#meeting-brief',
      markDone: false,
    });
    expect(detail).toBe('Time, place and job for this visit.');
  });

  it('asks for notes and actions after a meeting', () => {
    const { step, detail } = deriveNextStep({
      ...base,
      kind: 'meeting',
      startTime: at(12, 9),
    });

    expect(step).toEqual({
      label: 'Add notes and actions',
      href: '#meeting-observations',
      markDone: false,
    });
    expect(detail).toBe('Write what was said, then add actions.');
  });

  it('offers the done tap after an appointment and keeps the note beside it', () => {
    const { step, detail } = deriveNextStep({
      ...base,
      kind: 'appointment',
      startTime: at(12, 15),
    });

    expect(step).toEqual({
      label: 'Mark done',
      href: '#meeting-observations',
      markDone: true,
    });
    expect(detail).toBe('One tap when the visit is over.');
  });

  it('drops the done tap once a record is closed', () => {
    const completed = deriveNextStep({
      ...base,
      kind: 'appointment',
      status: 'completed',
    });
    expect(completed.step.markDone).toBe(false);
    expect(completed.step.label).toBe('Add a note');
    expect(completed.detail).toBe(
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
