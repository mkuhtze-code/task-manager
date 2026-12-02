import { describe, expect, it } from 'vitest';
import { canUseEnrichedItemSplit, captureSchedulingFields, extractCaptureEstimate, extractCapturePlaceCandidate, hasStrongJobNameMatch, resolveCaptureDueDate, stripAppliedCaptureTemporalPhrase, stripCaptureReminderLead, stripEncounterConditionPhrase } from '../captureSemantics';
import { parseThought } from '@/lib/unifiedInput/parse';

describe('Stage 5 capture semantics', () => {
  it('turns a reminder instruction into one clean task with its explicit weekday date', () => {
    const source = 'Remind me to call Ben on Friday';
    const parsed = parseThought(stripCaptureReminderLead(source), '2026-10-27');

    expect(parsed.intent).toBe('call Ben');
    expect(parsed.date).toBe('2026-10-30');
    expect(captureSchedulingFields({ timeRole: 'act', date: parsed.date })).toEqual({
      surfaceDate: null,
      dueDate: '2026-10-30',
    });
  });

  it('cleans reminder phrasing with and without the pronoun', () => {
    expect(stripCaptureReminderLead('Remind call Dana about the test invoice')).toBe('call Dana about the test invoice');
    expect(stripCaptureReminderLead('Remind me to call Dana about the test invoice')).toBe('call Dana about the test invoice');
    expect(stripCaptureReminderLead('Remind me call Dana about the test invoice')).toBe('call Dana about the test invoice');
  });

  it.each([
    ['Prepare the weekly toolbox talk about 20 minutes.', 'Prepare the weekly toolbox talk', 20],
    ['Write up the concrete test results about 35 minutes.', 'Write up the concrete test results', 35],
    ['Draft the variation claim 40 minutes', 'Draft the variation claim', 40],
  ])('extracts estimates and cleans titles', (input, expectedText, expectedMins) => {
    expect(extractCaptureEstimate(input)).toEqual({ text: expectedText, estimateMins: expectedMins });
  });


  it('removes tomorrow from a title only when the temporal date was applied', () => {
    const input = 'Email the council officer the updated traffic plan tomorrow';
    const dueDate = '2026-10-27';
    const scheduling = captureSchedulingFields({ timeRole: 'deadline', date: dueDate });
    expect(stripAppliedCaptureTemporalPhrase(input, input, !!(scheduling.dueDate || scheduling.surfaceDate)))
      .toBe('Email the council officer the updated traffic plan');
    expect(scheduling).toEqual({ surfaceDate: null, dueDate });
  });

  it('removes compact reminder leads without changing the action', () => {
    expect(stripCaptureReminderLead('Remind call Dana about the test invoice'))
      .toBe('call Dana about the test invoice');
    expect(stripCaptureReminderLead('Remind me to call Dana about the test invoice'))
      .toBe('call Dana about the test invoice');
  });

  it('removes the complete next-weekday phrase from an applied task title', () => {
    const title = 'Call Sam about the gutter measurements for Munstead Place next Monday';
    expect(stripAppliedCaptureTemporalPhrase(title, title, true))
      .toBe('Call Sam about the gutter measurements for Munstead Place');
  });

  it('preserves temporal wording when no date was successfully resolved', () => {
    expect(stripAppliedCaptureTemporalPhrase(
      'Email the council officer the updated traffic plan tomorrow',
      'Email the council officer the updated traffic plan tomorrow',
      false,
    )).toBe('Email the council officer the updated traffic plan tomorrow');
  });

  it('stores a deadline as due_date, not hide-until surface_date', () => {
    expect(captureSchedulingFields({ timeRole: 'deadline', date: '2026-10-28' })).toEqual({ surfaceDate: null, dueDate: '2026-10-28' });
  });

  it('does not schedule the booked event on the booking task', () => {
    expect(captureSchedulingFields({ timeRole: 'act', date: '2026-10-31', bookingAsAct: true })).toEqual({ surfaceDate: null, dueDate: null });
  });

  it('resolves next week to a due date without hiding the task', () => {
    const date = resolveCaptureDueDate("Call the scaffold yard about next week's delivery", null, '2026-10-26');
    expect(date).toBe('2026-11-02');
    expect(captureSchedulingFields({ timeRole: 'deadline', date })).toEqual({ surfaceDate: null, dueDate: '2026-11-02' });
  });

  it.each([
    ['Pick up the grinder from Eastside Tool Depot before lunch.', 'Eastside Tool Depot'],
    ["Book a table for 7pm Saturday at Rosa's Kitchen.", "Rosa's Kitchen"],
    ['Meet the client at North Gate entrance at 8am Monday.', 'North Gate entrance'],
    ["Drop the spare keys at Mum's place on the way home.", "Mum's place"],
  ])('recognizes a place-like span in %s', (input, expected) => {
    expect(extractCapturePlaceCandidate(input)).toBe(expected);
  });

  it('stops a numbered street address before following temporal and estimate language', () => {
    expect(extractCapturePlaceCandidate(
      'Replace the barge flashing at 897 Ridge Road, Riverhead tomorrow for about 1 hour.',
    )).toBe('897 Ridge Road, Riverhead');
  });

  it('denies weak substring job matches', () => {
    expect(hasStrongJobNameMatch('Write up the concrete test results', 'test job')).toBe(false);
    expect(hasStrongJobNameMatch('Prepare report for job 448', 'Job 448')).toBe(true);
  });
});

describe('applied temporal title cleanup', () => {
  it('removes the complete tomorrow-morning phrase while preserving the travel sequence', () => {
    expect(stripAppliedCaptureTemporalPhrase(
      'Head to the office first before heading to Mellons Bay tomorrow morning',
      'tomorrow morning',
      true,
    )).toBe('Head to the office first before heading to Mellons Bay');
  });
});

describe('event-triggered capture scheduling', () => {
  it('does not assign dates to encounter-triggered work, even if the source mentions today', () => {
    const source = 'Ask James about the invoice when I next see him, not today necessarily';
    expect(resolveCaptureDueDate(source, '2026-11-05', '2026-11-05')).toBeNull();
    expect(captureSchedulingFields({ timeRole: 'conditional', date: '2026-11-05' })).toEqual({
      surfaceDate: null,
      dueDate: null,
    });
  });

  it('removes an encounter condition from the task title while retaining it separately', () => {
    expect(
      stripEncounterConditionPhrase(
        'Ask James about the invoice when I next see him,',
        'Remind me to ask James about the invoice when I next see him, not today necessarily.',
      ),
    ).toBe('Ask James about the invoice');
    expect(stripEncounterConditionPhrase('Order replacement printer ink', 'Order replacement printer ink'))
      .toBe('Order replacement printer ink');
  });

  it('does not split provider items when the deterministic source contains a condition', () => {
    expect(canUseEnrichedItemSplit(true, [{ conditionRaw: 'when I next see him' }])).toBe(false);
    expect(canUseEnrichedItemSplit(true, [{ conditionRaw: 'if the quote arrives' }])).toBe(false);
    expect(canUseEnrichedItemSplit(true, [{ conditionRaw: undefined }])).toBe(true);
    expect(canUseEnrichedItemSplit(false, [])).toBe(false);
  });
});
