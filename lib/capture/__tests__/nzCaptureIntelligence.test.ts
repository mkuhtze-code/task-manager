import { describe, expect, it } from 'vitest';
import { findNzDateTimes } from '../nzDateTime';
import { parseFreeTextAction } from '../freeTextParser';
import { interpretCapture } from '../interpret';
import { interpretServerCapture } from '../serverCapture';
import type { CaptureGraphContext } from '../resolve';
import { classifyEmailAct } from '@/lib/integrations/emailTriage';
import { parseInboundEmail } from '@/lib/integrations/inboundEmailContent';

// Saturday 19 December 2026 (NZ local day).
const TODAY = '2026-12-19';

function capture(text: string) {
  return interpretCapture({ text, source: 'text', todayIso: TODAY });
}

describe('NZ relative date and time parser', () => {
  it.each([
    ['tomorrow arvo', { date: '2026-12-20', time: '15:00' }],
    ['next Tuesday', { date: '2026-12-22', time: null }],
    ['Thursday week', { date: '2026-12-24', time: null }],
    ['the 12th', { date: '2027-01-12', time: null }],
    ['end of the month', { date: '2026-12-31', time: null }],
    ['this arvo', { date: '2026-12-19', time: '15:00' }],
    ['after smoko', { date: '2026-12-19', time: '10:00' }],
    ['Monday morning', { date: '2026-12-21', time: '09:00' }],
    ['in a fortnight', { date: '2027-01-02', time: null }],
    ['by Friday', { date: '2026-12-25', time: null }],
    ['before the 20th', { date: '2026-12-20', time: null }],
  ])('resolves %s from the owner words only', (phrase, expected) => {
    const mentions = findNzDateTimes(`Do the thing ${phrase}`, TODAY);
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject(expected);
  });

  it('keeps vague phrases vague and never invents a date', () => {
    const mentions = findNzDateTimes('Call the plumber next week some time', TODAY);
    expect(mentions[0]).toMatchObject({ raw: 'next week some time', date: null, kind: 'vague' });
    const result = capture('Call the plumber next week some time');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].dueDate).toBeNull();
    expect(result.proposals[0].surfaceDate).toBeNull();
  });

  it('does not mistake a street ordinal or coat count for a calendar day', () => {
    expect(findNzDateTimes('Go to 42nd Street', TODAY)).toHaveLength(0);
    expect(findNzDateTimes('Apply the 3rd coat', TODAY)).toHaveLength(0);
  });
});

describe('broad NZ-style capture phrase table', () => {
  it.each([
    {
      text: 'Give Ben a bell tomorrow arvo',
      summary: /call ben/i,
      date: '2026-12-20',
      time: '15:00',
      meeting: 'call',
      task: false,
    },
    {
      text: 'Suss out the flashing at the garage tomorrow morning',
      summary: /suss.*flashing/i,
      date: '2026-12-20',
      time: '09:00',
      meeting: null,
      task: true,
    },
    {
      text: 'I need to get the quote sorted before the 20th',
      summary: /quote/i,
      date: '2026-12-20',
      time: null,
      meeting: null,
      task: true,
    },
    {
      text: 'The tyres need doing by Thursday week',
      summary: /tyres/i,
      date: '2026-12-24',
      time: null,
      meeting: null,
      task: true,
    },
    {
      text: 'Can you please chase Hendo for the invoice by the 12th',
      summary: /chase.*invoice/i,
      date: '2027-01-12',
      time: null,
      meeting: null,
      task: true,
    },
    {
      text: 'Have a look at the leaking tap after smoko',
      summary: /leaking tap/i,
      date: '2026-12-19',
      time: '10:00',
      meeting: null,
      task: true,
    },
    {
      text: 'Reflash the valley gutter on Monday morning',
      summary: /reflash.*valley gutter/i,
      date: '2026-12-21',
      time: '09:00',
      meeting: null,
      task: true,
    },
    {
      text: 'Catch up with Sam next Tuesday at 2pm',
      summary: /catch up.*sam/i,
      date: '2026-12-22',
      time: '14:00',
      meeting: 'meeting',
      task: false,
    },
    {
      text: 'Email the engineer the revised pour sequence before Friday',
      summary: /engineer.*pour sequence/i,
      date: '2026-12-25',
      time: null,
      meeting: null,
      task: true,
    },
    {
      text: 'Book a table for 6:30 Thursday at Harbour View Bistro',
      summary: /book.*table|harbour view/i,
      // Booking-for-event stays a task action; its event date/time is kept off
      // the action fields by design.
      date: null,
      time: null,
      meeting: null,
      task: true,
    },
  ])('$text', ({ text, summary, date, time, meeting, task }) => {
    const result = capture(text);
    const proposal = result.proposals.find((item) => !item.blocked);
    expect(proposal, JSON.stringify(result.proposals)).toBeDefined();
    expect(proposal!.summary).toMatch(summary);
    expect(proposal!.dueDate ?? proposal!.surfaceDate).toBe(date);
    expect(proposal!.intendedTime).toBe(time);
    expect(proposal!.meetingKind ?? null).toBe(meeting);
    if (meeting) {
      expect(task).toBe(false);
    } else {
      expect(proposal!.timeRole === 'act' || proposal!.timeRole === 'deadline').toBe(task);
    }
  });

  it('keeps comprehension gates: questions, hedges, negatives and completed work stay out', () => {
    for (const text of [
      'Maybe I should call the supplier tomorrow',
      'Could you explain what I should do about the supplier?',
      "Don't call Sarah tomorrow",
      'I already emailed James yesterday',
      'The membrane looks blistered in two spots',
      'hmm',
    ]) {
      const result = capture(text);
      expect(result.proposals.filter((proposal) => !proposal.blocked), text).toHaveLength(0);
    }
  });

  it('parses free slang and conversational frames without the old fixed verb list', () => {
    expect(parseFreeTextAction('My mate asked me to ring him next Tuesday', TODAY)).toMatchObject({
      summary: 'Ring him',
      actionVerb: 'ring',
      requestedDate: '2026-12-22',
    });
    expect(parseFreeTextAction('Chuck the offcuts in the skip this arvo', TODAY)).toMatchObject({
      summary: 'Chuck the offcuts in the skip',
      actionVerb: 'chuck',
      requestedTime: '15:00',
    });
    expect(parseFreeTextAction('Sort out the accounts before the 20th', TODAY)).toMatchObject({
      summary: 'Sort out the accounts',
      requestedDate: '2026-12-20',
    });
  });
});

describe('job auto-link boundaries and single-job persistence', () => {
  const graph = (jobs: CaptureGraphContext['jobs']): CaptureGraphContext => ({ tasks: [], jobs, places: [] });

  it('links Job 12 and never Job 120 from a shared prefix', () => {
    const context = { graph: graph([
      { id: 'job-12', name: 'Job 12' },
      { id: 'job-120', name: 'Job 120' },
    ]), acceptedCorrections: [], learnedEvidence: [] };
    const result = interpretServerCapture({
      text: 'Call Ben about Job 12 tomorrow arvo and email Sam the quote',
      userId: 'u', todayIso: TODAY, context,
    });
    expect(result.proposals.length).toBeGreaterThanOrEqual(2);
    expect(result.proposals.every((proposal) => proposal.jobId === 'job-12')).toBe(true);
    expect(result.proposals.some((proposal) => proposal.dueDate === '2026-12-20' && proposal.intendedTime === '15:00')).toBe(true);
  });

  it('does not link a short job name inside an ordinary word or article', () => {
    const context = { graph: graph([
      { id: 'job-st', name: 'St' },
      { id: 'job-a', name: 'A' },
    ]), acceptedCorrections: [], learnedEvidence: [] };
    const result = interpretServerCapture({
      text: 'Call Ben about the street address tomorrow',
      userId: 'u', todayIso: TODAY, context,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].jobId).toBeNull();
  });

  it('keeps one named job linked across the whole capture', () => {
    const context = { graph: graph([
      { id: 'job-mellons', name: 'Mellons Bay' },
      { id: 'job-river', name: 'Riverside Apartments' },
    ]), acceptedCorrections: [], learnedEvidence: [] };
    const result = interpretServerCapture({
      text: 'Mellons Bay job: call Ben tomorrow, email Sarah the quote, and pick up the keys from Hobson Street on Monday morning.',
      userId: 'u', todayIso: TODAY, context,
    });
    expect(result.proposals.length).toBeGreaterThanOrEqual(2);
    expect(result.proposals.every((proposal) => proposal.jobId === 'job-mellons')).toBe(true);
  });
});

describe('email triage regression', () => {
  it('finds the request after greeting and context, with a real confidence score', () => {
    const result = classifyEmailAct([
      'Hi Sam,',
      'Thanks for the update.',
      'Could you please send the revised quote by Friday?',
      'Thanks,',
      'Sam',
      'Sent from my iPhone',
    ].join('\n'));
    expect(result).toMatchObject({ intent: 'user_request', responsibility: 'user' });
    expect(result.confidence).toBeGreaterThan(0.75);
    expect(result.confidence).toBeLessThanOrEqual(0.98);
    expect(result.explanation).toContain('clause');
  });

  it('does not use one fixed confidence constant per intent', () => {
    const polite = classifyEmailAct('Could you please send the revised quote by Friday?');
    const terse = classifyEmailAct('Send the quote.');
    const unclear = classifyEmailAct('The quote should be sorted soon.');
    expect(polite.confidence).not.toBe(terse.confidence);
    expect(polite.confidence).toBeGreaterThan(unclear.confidence);
    for (const value of [polite.confidence, terse.confidence, unclear.confidence]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it.each([
    ["Hi Sam, I've sent the compliance documents.", 'completed_update', 'none'],
    ["Hi Sam, I'll send the revised quote by Friday.", 'sender_commitment', 'sender'],
    ['Hi Sam, please find attached the job photos.', 'information', 'none'],
    ['Hi Sam, could you tell me when the quote will be ready?', 'question', 'unclear'],
    ['Hi Sam, have you received the quote?', 'question', 'unclear'],
    ['Need the quote by Friday.', 'unclear', 'unclear'],
  ])('classifies %s as %s', (text, intent, responsibility) => {
    expect(classifyEmailAct(text)).toMatchObject({ intent, responsibility });
  });

  it('keeps a clean summary in Info and never footer junk', () => {
    const parsed = parseInboundEmail({
      subject: 'Roof leak at 42 Main St',
      text: [
        'Hi Mike,',
        'Could you please inspect the roof leak and send a quote by Friday?',
        'Thanks,',
        'Client',
        'Get Outlook for Android<https://aka.ms/AAexample>',
        'This email and any attachments is confidential. If you received this email in error, delete it.',
      ].join('\n'),
    });
    expect(parsed.summary).toContain('inspect the roof leak');
    expect(parsed.summary).not.toMatch(/Get Outlook|aka\.ms|confidential|Thanks,|Client/i);
    expect(parsed.authoredText).not.toMatch(/Get Outlook|aka\.ms|confidential|Thanks,/i);
  });
});
