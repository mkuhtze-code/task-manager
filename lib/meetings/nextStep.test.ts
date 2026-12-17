import { describe, expect, it } from 'vitest';
import { deriveNextStep } from '@/lib/meetings/nextStep';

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

describe('the next-step wrapper', () => {
  it('reads a missing kind as a meeting and exposes the planner plan', () => {
    const missing = deriveNextStep({ ...base, kind: null });
    expect(missing.plan.kind).toBe('meeting');
    expect(missing.plan.kindLabel).toBe('Meeting');
    expect(deriveNextStep({ ...base, kind: 'call' }).plan.kind).toBe('call');
  });

  it('asks for people for a meeting that has none', () => {
    const { step, detail, plan } = deriveNextStep({ ...base, kind: 'meeting' });
    expect(plan.phase).toBe('upcoming');
    expect(step).toEqual({
      label: 'Add people',
      href: null,
      action: { kind: 'panel', label: 'Add people', panel: 'people' },
    });
    expect(detail).toBe('Name who will be there.');
  });

  it('returns a null step when cancelled even though the plan still has detail', () => {
    const cancelled = deriveNextStep({ ...base, kind: 'call', status: 'cancelled' });
    expect(cancelled.step).toBeNull();
    expect(cancelled.detail).toBe('This commitment was cancelled. You can still edit the record.');
  });

  it('turns link actions into hrefs the wrapper can render', () => {
    const join = deriveNextStep({
      ...base,
      kind: 'call',
      details: { joinUrl: 'https://meet.example.com/room' },
    });
    expect(join.step).toEqual({
      label: 'Join call',
      href: 'https://meet.example.com/room',
      action: { kind: 'link', label: 'Join call', href: 'https://meet.example.com/room' },
    });
    expect(join.detail).toBe('Call details are ready.');
  });

  it('follows the clock for ended and done records', () => {
    const ended = deriveNextStep({ ...base, kind: 'meeting', startTime: at(14, 9, 15) });
    expect(ended.plan.phase).toBe('past');
    expect(ended.step?.label).toBe('Add notes and actions');
    expect(ended.step?.href).toBeNull();
    expect(ended.detail).toBe('Write what was said, then add actions.');

    const done = deriveNextStep({ ...base, kind: 'meeting', status: 'completed' });
    expect(done.plan.phase).toBe('done');
    expect(done.step?.label).toBe('Add notes and actions');
    expect(done.detail).toBe('Marked done. Notes and actions can still be added.');

    const noShow = deriveNextStep({ ...base, kind: 'meeting', status: 'no_show' });
    expect(noShow.plan.phase).toBe('no_show');
    expect(noShow.detail).toBe('Not attended. Notes and actions can still be added.');

    const appointment = deriveNextStep({ ...base, kind: 'appointment', startTime: at(12, 15) });
    expect(appointment.step?.label).toBe('Mark done');
    expect(appointment.step?.action.kind).toBe('done');
    expect(appointment.step?.href).toBeNull();
    expect(appointment.detail).toBe('One tap when it is over.');
  });
});
