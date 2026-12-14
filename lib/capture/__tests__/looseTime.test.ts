import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { findLooseTime, normalizeClock } from '../looseTime';

const TODAY = '2026-12-14';
const SCHEDULE = { workStart: '06:30', workEnd: '16:30' };

function first(text: string, schedule?: { workStart?: string | null; workEnd?: string | null } | null) {
  const result = interpretCapture({ text, source: 'text', todayIso: TODAY, schedule });
  return result.proposals.find((proposal) => !proposal.blocked) ?? result.proposals[0];
}

describe('loose time', () => {
  it('maps "first thing" to his own work start', () => {
    expect(first('Call Ben first thing', SCHEDULE)?.intendedTime).toBe('06:30');
  });

  it('maps "end of the day" to his own work end', () => {
    expect(first('Email Sarah end of the day', SCHEDULE)?.intendedTime).toBe('16:30');
  });

  it('maps "this arvo" to the afternoon and today', () => {
    const proposal = first('Call Ben this arvo', SCHEDULE);
    expect(proposal?.intendedTime).toBe('15:00');
    expect(proposal?.dueDate ?? proposal?.surfaceDate).toBe(TODAY);
  });

  it('leaves the clock empty when no work hours are set', () => {
    expect(first('Call Ben first thing', null)?.intendedTime ?? null).toBeNull();
    expect(first('Email Sarah end of the day', null)?.intendedTime ?? null).toBeNull();
  });

  it('never invents a time he did not say', () => {
    expect(first('Call Ben', SCHEDULE)?.intendedTime ?? null).toBeNull();
  });

  it('keeps the existing smoko and end-of-week handling', () => {
    expect(first('Call Sarah after smoko', SCHEDULE)?.intendedTime).toBe('10:00');
    const invoice = first('Invoice James end of the week', SCHEDULE);
    expect(invoice?.dueDate).toBe('2026-12-18');
  });

  it('applies a time phrase he already corrected', () => {
    const result = interpretCapture({
      text: 'Call Ben after smoko',
      source: 'text',
      todayIso: TODAY,
      schedule: SCHEDULE,
      learnedTimePhrases: [{ phrase: 'after smoko', time: '10:30' }],
    });
    expect(result.proposals[0]?.intendedTime).toBe('10:30');
  });

  it('reads a loose phrase without a schedule as a period, not a clock', () => {
    expect(findLooseTime('Call Ben first thing', null)).toEqual({
      raw: 'first thing',
      period: 'start',
      clock: null,
    });
  });

  it('accepts only real clocks', () => {
    expect(normalizeClock('7:30')).toBe('07:30');
    expect(normalizeClock('07:30:00')).toBe('07:30');
    expect(normalizeClock('25:00')).toBeNull();
    expect(normalizeClock('')).toBeNull();
  });
});
