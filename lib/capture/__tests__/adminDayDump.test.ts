import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';

const TODAY = '2026-12-10';

/**
 * A second day dump, written independently of the December dump. It uses a
 * different day, a different kind of work and different instruction frames:
 * a personal reminder, a stated length, a priority aside and a direction to
 * the app. The frame rules must generalize to it without new phrases.
 */
const ADMIN_DUMP = `Wednesday is admin day. I need to be up at 6:45, that is only a reminder, not something to schedule. Leave home at 7:30 to be at the clinic by 8:10. At 8:30 I have a review with Nadia about the March rosters. Allow 60 minutes, we need to cover the new hires. I need to print the roster before that meeting. Around 10:30 the pharmacy will call about the order, that should take 20 minutes. Call the courier about the missing box before 4, 15 minutes. Lunch somewhere between 12 and 1, allow 30 minutes, not a work task. Draft the April rota for 60 minutes in the afternoon. Email the rota to Nadia by Thursday morning. Send the receipts to accounts, 10 minutes, by Friday. Book the room for the training on the 21st. That's all. The rota is the top priority, show me anything that does not fit.`;

function run() {
  return interpretCapture({ text: ADMIN_DUMP, source: 'text', todayIso: TODAY });
}

function bySource(result: ReturnType<typeof run>, pattern: RegExp) {
  return result.proposals.find((proposal) => pattern.test(proposal.sourceText ?? ''));
}

describe('Second day dump — the same frame rules apply', () => {
  it('does not make a reminder, an aside or a direction into work', () => {
    const { proposals } = run();
    const sources = proposals.map((proposal) => proposal.sourceText ?? '');
    expect(sources.some((source) => /just a reminder|not something to schedule/i.test(source))).toBe(false);
    expect(sources.some((source) => /top priority|show me anything/i.test(source))).toBe(false);
    expect(sources.some((source) => /that'?s all/i.test(source))).toBe(false);
    expect(sources.some((source) => /not a work task/i.test(source))).toBe(false);
  });

  it('does not add a row for a stated length', () => {
    const { proposals } = run();
    expect(proposals.some((proposal) => /^(?:allow|take)\b/i.test(proposal.summary))).toBe(false);
    expect(proposals.some((proposal) => /^\d+\s*(?:minutes?|hours?)$/i.test(proposal.summary))).toBe(false);
  });

  it('keeps the review at 8:30 with the stated hour', () => {
    const result = run();
    const row = bySource(result, /review with Nadia/i);
    expect(row).toMatchObject({ intendedTime: '08:30', estimateMins: 60 });
  });

  it('keeps the pharmacy call at its clock time and length', () => {
    const result = run();
    const row = bySource(result, /pharmacy/i);
    expect(row).toMatchObject({ intendedTime: '10:30', estimateMins: 20 });
  });

  it('keeps the courier call with its stated length', () => {
    const row = bySource(run(), /courier/i);
    expect(row?.estimateMins).toBe(15);
  });

  it('keeps the rota work as one afternoon block', () => {
    const row = bySource(run(), /April rota/i);
    expect(row).toMatchObject({ intendedTime: '15:00', estimateMins: 60 });
  });

  it('keeps the receipts with their length and Friday deadline', () => {
    const row = bySource(run(), /receipts/i);
    expect(row).toMatchObject({ estimateMins: 10, dueDate: '2026-12-11' });
  });

  it('keeps the room booking and the roster print as real acts', () => {
    const result = run();
    expect(result.proposals.some((proposal) => /Book the room/i.test(proposal.summary))).toBe(true);
    expect(result.proposals.some((proposal) => /print the roster/i.test(proposal.summary))).toBe(true);
  });

  it('stays a short plan, not a wall of frames', () => {
    expect(run().proposals.length).toBeLessThanOrEqual(12);
  });
});
