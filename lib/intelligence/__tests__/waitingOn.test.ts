import { describe, expect, it } from 'vitest';
import {
  buildWaitingOn,
  calendarDaysBetween,
  DEFAULT_WAIT_DAYS,
  learnWaitTiming,
  parseWaitDate,
  WAIT_KIND_LABELS,
  type InferredAssignment,
  type InferredOffer,
  type WaitKind,
  type WaitingRecord,
} from '../waitingOn';
import { findNzDateTimes } from '@/lib/capture/nzDateTime';

const TODAY = '2026-12-19';

function record(overrides: Partial<WaitingRecord> & Pick<WaitingRecord, 'id' | 'title' | 'kind' | 'waitingOn' | 'sinceDate'>): WaitingRecord {
  return {
    followUpOn: null,
    followUpDefault: null,
    note: null,
    sourceType: null,
    sourceId: null,
    followUpTaskId: null,
    resolvedAt: null,
    createdAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

describe('waiting-on reading', () => {
  const cases: Array<{
    name: string;
    input: Parameters<typeof buildWaitingOn>[0];
    expectedLine: string;
    expectedFollowUp: 'message' | 'email' | 'task' | null;
    expectedStatus?: 'due' | 'scheduled' | 'no_date';
  }> = [
    {
      name: 'quote sent yesterday with no follow-up date',
      input: {
        today: TODAY,
        records: [record({
          id: 'wait-quote-yesterday',
          title: 'Quote for Henderson',
          kind: 'quote',
          waitingOn: 'Client',
          sinceDate: '2026-12-18',
        })],
      },
      expectedLine: 'Quote for Henderson — waiting on Client since yesterday. No follow-up date set.',
      expectedFollowUp: null,
    },
    {
      name: 'quote sent three weeks ago with a follow-up now due',
      input: {
        today: TODAY,
        records: [record({
          id: 'wait-quote-old',
          title: 'Quote for Henderson',
          kind: 'quote',
          waitingOn: 'Client',
          sinceDate: '2026-11-28',
          followUpOn: '2026-12-05',
        })],
      },
      expectedLine: 'Quote for Henderson — waiting on Client since 3 weeks ago. Follow up: send a message.',
      expectedFollowUp: 'message',
    },
    {
      name: 'email unanswered with follow-up due today',
      input: {
        today: TODAY,
        records: [record({
          id: 'wait-email',
          title: 'Invoice query to supplier',
          kind: 'email',
          waitingOn: 'Sam',
          sinceDate: '2026-12-15',
          followUpOn: TODAY,
        })],
      },
      expectedLine: 'Invoice query to supplier — waiting on Sam since 4 days ago. Follow up: send an email.',
      expectedFollowUp: 'email',
    },
    {
      name: 'team task pushed and still open',
      input: {
        today: TODAY,
        assignments: [{
          id: 'assign-1',
          kind: 'job',
          title: 'Fix tap',
          waitingOn: 'Sam',
          sinceDate: '2026-12-18',
        } satisfies InferredAssignment],
      },
      expectedLine: 'Job handover: Fix tap — waiting on Sam since yesterday. No follow-up date set.',
      expectedFollowUp: null,
    },
    {
      name: 'meeting ask with follow-up set for tomorrow',
      input: {
        today: TODAY,
        records: [record({
          id: 'wait-meeting',
          title: 'Site measure for Riverside',
          kind: 'meeting_ask',
          waitingOn: 'Builder',
          sinceDate: '2026-12-17',
          followUpOn: '2026-12-20',
        })],
      },
      expectedLine: 'Site measure for Riverside — waiting on Builder since 2 days ago. Follow-up set for tomorrow.',
      expectedFollowUp: null,
      expectedStatus: 'scheduled',
    },
    {
      name: 'nothing waiting',
      input: { today: TODAY, records: [], offers: [], assignments: [] },
      expectedLine: 'Nothing is waiting on anyone.',
      expectedFollowUp: null,
    },
  ];

  for (const testCase of cases) {
    it(testCase.name, () => {
      const result = buildWaitingOn(testCase.input);
      if (testCase.expectedFollowUp === null && testCase.name === 'nothing waiting') {
        expect(result.empty).toBe(true);
        expect(result.items).toHaveLength(0);
        expect(result.line).toBe(testCase.expectedLine);
        return;
      }
      expect(result.items).toHaveLength(1);
      const item = result.items[0];
      expect(item.line).toBe(testCase.expectedLine);
      if (testCase.expectedFollowUp === null) {
        expect(item.followUp).toBeNull();
        expect(item.followUpStatus).toBe(testCase.expectedStatus ?? 'no_date');
      } else {
        expect(item.followUpStatus).toBe('due');
        expect(item.followUp?.kind).toBe(testCase.expectedFollowUp);
        expect(item.followUp?.ownerConfirms).toBe(true);
      }
    });
  }

  it('builds plain email, message and task drafts without sending or creating anything', () => {
    const email = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email-draft', title: 'Invoice query', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-15', followUpOn: TODAY, followUpDefault: 'email',
      })],
    }).items[0].followUp;
    expect(email).toMatchObject({
      kind: 'email',
      subject: 'Following up: Invoice query',
      body: 'Hi Sam,\n\nJust following up on Invoice query. Is there an update?\n\nThanks',
      ownerConfirms: true,
    });

    const message = buildWaitingOn({
      today: TODAY,
      offers: [{
        id: 'offer-1', title: 'Fix tap', waitingOn: 'Sam', sinceDate: '2026-12-18', offerState: 'pending',
      } satisfies InferredOffer],
    }).items[0];
    expect(message.line).toBe('Task offer: Fix tap — waiting on Sam since yesterday. No follow-up date set.');
    expect(message.followUp).toBeNull();

    const task = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-task', title: 'Book crane', kind: 'other', waitingOn: 'Sam',
        sinceDate: '2026-12-10', followUpOn: '2026-12-12', followUpDefault: 'task',
      })],
    }).items[0];
    expect(task.followUp).toMatchObject({
      kind: 'task',
      taskText: 'Follow up with Sam on Book crane',
      ownerConfirms: true,
    });
    expect(task.line).toContain('Follow up: add a task.');
  });

  it('never invents a date when a wait has none, and keeps a future date as plain text', () => {
    const noDate = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-no-date', title: 'Awaiting council answer', kind: 'other',
        waitingOn: 'Council', sinceDate: null,
      })],
    }).items[0];
    expect(noDate.sinceDate).toBeNull();
    expect(noDate.line).toBe('Awaiting council answer — waiting on Council with no date set. No follow-up date set.');

    const futureSince = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-future', title: 'Awaiting answer', kind: 'other',
        waitingOn: 'Alex', sinceDate: '2026-12-24',
      })],
    }).items[0];
    expect(futureSince.line).toBe('Awaiting answer — waiting on Alex since Thu 24 Dec. No follow-up date set.');
  });
});

describe('waiting date regressions', () => {
  it('uses the shared parser for relative past and future phrases', () => {
    expect(parseWaitDate('yesterday', TODAY)).toMatchObject({ date: '2026-12-18', status: 'ok' });
    expect(parseWaitDate('3 weeks ago', TODAY)).toMatchObject({ date: '2026-11-28', status: 'ok' });
    expect(parseWaitDate('two days ago', TODAY)).toMatchObject({ date: '2026-12-17', status: 'ok' });
    expect(parseWaitDate('tomorrow', TODAY)).toMatchObject({ date: '2026-12-20', status: 'ok' });
    expect(parseWaitDate('2026-12-01', TODAY)).toMatchObject({ date: '2026-12-01', status: 'ok' });
  });

  it('keeps vague and missing dates empty, with a clear status', () => {
    expect(parseWaitDate('', TODAY)).toMatchObject({ date: null, status: 'none' });
    expect(parseWaitDate(null, TODAY)).toMatchObject({ date: null, status: 'none' });
    expect(parseWaitDate('sometime next week', TODAY)).toMatchObject({ date: null, status: 'vague' });
    expect(parseWaitDate('soon', TODAY)).toMatchObject({ date: null, status: 'no_date' });
    expect(parseWaitDate('2026-02-31', TODAY)).toMatchObject({ date: null, status: 'no_date' });
  });

  it('finds past relative phrases in the shared NZ parser', () => {
    const mentions = findNzDateTimes('waiting since three weeks ago', TODAY);
    expect(mentions).toEqual([
      expect.objectContaining({ date: '2026-11-28', kind: 'relative_day', confidence: 'high' }),
    ]);
  });

  it('counts calendar days across month, year and DST boundaries without drift', () => {
    expect(calendarDaysBetween('2026-09-27', '2026-09-28')).toBe(1);
    expect(calendarDaysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(calendarDaysBetween('2026-11-28', TODAY)).toBe(21);
    expect(calendarDaysBetween('bad-date', TODAY)).toBeNull();
  });
});

describe('closing waits from real evidence', () => {
  it('closes an email wait on a real reply and shows the unblocked next step', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email',
        title: 'Invoice query to supplier',
        kind: 'email',
        waitingOn: 'Sam',
        sinceDate: '2026-12-15',
        createdAt: '2026-12-15T08:00:00.000Z',
      })],
      evidence: {
        replies: [{
          id: 'mail-1',
          fromAddress: 'sam@example.com',
          subject: 'Re: Invoice query',
          body: 'Here is the invoice.',
          receivedAt: '2026-12-18T09:00:00.000Z',
          receivedDate: '2026-12-18',
        }],
        nextOnToday: 'Send revised quote',
      },
    });
    expect(result.items).toHaveLength(0);
    expect(result.empty).toBe(true);
    expect(result.closed).toHaveLength(1);
    expect(result.closed[0]).toMatchObject({
      closedReason: 'reply_email',
      closedAt: '2026-12-18T09:00:00.000Z',
      unblocked: 'Next step on Today: Send revised quote.',
    });
    expect(result.closed[0].line).toBe(
      'Invoice query to supplier — closed by a reply email yesterday. Next step on Today: Send revised quote.',
    );
  });

  it('closes an accepted team task when the pushed task is completed', () => {
    const result = buildWaitingOn({
      today: TODAY,
      offers: [{
        id: 'offer-1',
        title: 'Fix tap',
        waitingOn: 'Sam',
        sinceDate: '2026-12-15',
        offerState: 'accepted',
        jobId: 'job-1',
      }],
      evidence: {
        offers: [{
          id: 'offer-1',
          title: 'Fix tap',
          waitingOn: 'Sam',
          status: 'accepted',
          jobId: 'job-1',
          resolvedAt: '2026-12-15T10:00:00.000Z',
          taskStatus: 'done',
          taskCompletedAt: '2026-12-18T15:00:00.000Z',
        }],
        nextTaskByJob: { 'job-1': 'Send invoice' },
      },
    });
    expect(result.items).toHaveLength(0);
    expect(result.closed[0]).toMatchObject({
      closedReason: 'team_task_completed',
      unblocked: 'Next on this job: Send invoice.',
    });
    expect(result.closed[0].line).toBe(
      'Pushed task: Fix tap — closed when the team task was completed yesterday. Next on this job: Send invoice.',
    );
  });

  it('closes a completed handover and uses a job next step only when one exists', () => {
    const result = buildWaitingOn({
      today: TODAY,
      assignments: [{
        id: 'assign-1',
        kind: 'job',
        title: 'Riverside handover',
        waitingOn: 'Sam',
        sinceDate: '2026-12-16',
        jobId: 'job-1',
      }],
      evidence: {
        assignments: [{
          id: 'assign-1',
          kind: 'job',
          title: 'Riverside handover',
          waitingOn: 'Sam',
          status: 'open',
          jobId: 'job-1',
          doneAt: '2026-12-18T12:00:00.000Z',
        }],
        nextTaskByJob: { 'job-1': 'Book inspection' },
      },
    });
    expect(result.items).toHaveLength(0);
    expect(result.closed[0]).toMatchObject({
      closedReason: 'handover_completed',
      unblocked: 'Next on this job: Book inspection.',
    });

    const noNext = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-nothing-next', title: 'Quote for Henderson', kind: 'quote', waitingOn: 'Client',
        sinceDate: '2026-12-10', outcome: 'declined', outcomeAt: '2026-12-18T09:00:00.000Z',
      })],
    });
    expect(noNext.closed[0]).toMatchObject({ closedReason: 'quote_declined', unblocked: null });
    expect(noNext.closed[0].line).toBe('Quote for Henderson — closed when the quote was declined yesterday.');
  });

  it('closes an accepted quote with the owner-recorded outcome', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-quote',
        title: 'Quote for Henderson',
        kind: 'quote',
        waitingOn: 'Client',
        sinceDate: '2026-12-10',
        sourceType: 'job',
        sourceId: 'job-1',
        outcome: 'accepted',
        outcomeAt: '2026-12-18T10:00:00.000Z',
      })],
      evidence: { nextTaskByJob: { 'job-1': 'Send contract' } },
    });
    expect(result.items).toHaveLength(0);
    expect(result.closed[0]).toMatchObject({
      closedReason: 'quote_accepted',
      unblocked: 'Next on this job: Send contract.',
    });
    expect(result.closed[0].line).toBe(
      'Quote for Henderson — closed when the quote was accepted yesterday. Next on this job: Send contract.',
    );
  });

  it('closes a meeting ask only when the linked meeting is done and has a completion time', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-meeting',
        title: 'Site measure for Riverside',
        kind: 'meeting_ask',
        waitingOn: 'Builder',
        sinceDate: '2026-12-17',
        createdAt: '2026-12-17T00:00:00.000Z',
        sourceType: 'meeting',
        sourceId: 'meeting-1',
      })],
      evidence: {
        meetings: [{
          id: 'meeting-1',
          text: 'Site measure',
          status: 'completed',
          completedAt: '2026-12-19T02:00:00.000Z',
        }],
        nextOnToday: 'Call supplier',
      },
    });
    expect(result.items).toHaveLength(0);
    expect(result.closed[0]).toMatchObject({
      closedReason: 'meeting_completed',
      unblocked: 'Next step on Today: Call supplier.',
    });
    expect(result.closed[0].line).toBe(
      'Site measure for Riverside — closed when the meeting covered the ask today. Next step on Today: Call supplier.',
    );
  });

  it('keeps a wait open when evidence is weak or partial and says what is missing', () => {
    const partialSender = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email-partial', title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam Smith',
        sinceDate: '2026-12-15', createdAt: '2026-12-15T08:00:00.000Z',
      })],
      evidence: { replies: [{
        id: 'mail-1', fromAddress: 'sam@example.com', subject: 'Re: Invoice query', body: 'Here it is.',
        receivedAt: '2026-12-18T09:00:00.000Z', receivedDate: '2026-12-18',
      }] },
    });
    expect(partialSender.items).toHaveLength(1);
    expect(partialSender.closed).toHaveLength(0);
    expect(partialSender.items[0].evidenceNote).toContain('does not fully match Sam Smith');

    const wrongThread = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email-thread', title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-15', createdAt: '2026-12-15T08:00:00.000Z',
      })],
      evidence: { replies: [{
        id: 'mail-2', fromAddress: 'sam@example.com', subject: 'Re: Saturday plans', body: 'See you there.',
        receivedAt: '2026-12-18T09:00:00.000Z', receivedDate: '2026-12-18',
      }] },
    });
    expect(wrongThread.items).toHaveLength(1);
    expect(wrongThread.closed).toHaveLength(0);
    expect(wrongThread.items[0].evidenceNote).toContain('does not mention Invoice query to supplier');

    const unlinkedMeeting = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-meeting-unlinked', title: 'Site measure for Riverside', kind: 'meeting_ask', waitingOn: 'Builder',
        sinceDate: '2026-12-17', createdAt: '2026-12-17T00:00:00.000Z',
      })],
      evidence: { meetings: [{
        id: 'meeting-1', text: 'Site measure', status: 'completed', completedAt: '2026-12-18T02:00:00.000Z',
      }] },
    });
    expect(unlinkedMeeting.items).toHaveLength(1);
    expect(unlinkedMeeting.closed).toHaveLength(0);
    expect(unlinkedMeeting.items[0].evidenceNote).toContain('not linked to it');
  });

  it('never reopens a closed wait from a stale or later reply', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-closed', title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-15', createdAt: '2026-12-15T08:00:00.000Z',
        closedAt: '2026-12-18T09:00:00.000Z', closedReason: 'reply_email',
      })],
      evidence: { replies: [{
        id: 'mail-again', fromAddress: 'sam@example.com', subject: 'Re: Invoice query', body: 'One more thing.',
        receivedAt: '2026-12-19T09:00:00.000Z', receivedDate: '2026-12-19',
      }] },
    });
    expect(result.items).toHaveLength(0);
    expect(result.closed).toHaveLength(1);
    expect(result.closed[0]).toMatchObject({
      id: 'wait-closed',
      closedAt: '2026-12-18T09:00:00.000Z',
      closedReason: 'reply_email',
    });
  });
});

function closedHistory(kind: WaitKind, days: number[]) {
  return days.map((value) => ({ kind, days: value }));
}

describe('learning follow-up timing', () => {
  it('shows a labelled default and stays quiet when there is no history', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-old-no-history', title: 'Quote for Henderson', kind: 'quote', waitingOn: 'Client',
        sinceDate: '2026-11-01',
      })],
      timing: { history: [], overrides: {} },
    });
    expect(result.timing.map((item) => item.label)).toEqual([
      'Quote sent', 'Reply email', 'Team handout', 'Meeting ask', 'Follow-up',
    ]);
    expect(Object.values(WAIT_KIND_LABELS)).toEqual([
      'Quote sent', 'Reply email', 'Team handout', 'Meeting ask', 'Follow-up',
    ]);
    const quote = result.timing.find((item) => item.kind === 'quote');
    expect(quote).toMatchObject({
      normalDays: DEFAULT_WAIT_DAYS.quote,
      source: 'default',
      sampleCount: 0,
      rangeMinDays: null,
      rangeMaxDays: null,
      wideVariation: false,
    });
    expect(result.items[0]).toMatchObject({ openDays: 48, late: false, lateLine: null, followUp: null });
    expect(result.items[0].line).toBe(
      'Quote for Henderson — waiting on Client since 48 days ago. No follow-up date set.',
    );
  });

  it('adds one quiet late line when history says the wait is open longer than normal', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email-late', title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
      })],
      timing: { history: closedHistory('email', [2, 4, 5]) },
    });
    expect(result.timing.find((item) => item.kind === 'email')).toMatchObject({
      normalDays: 4,
      source: 'learned',
      sampleCount: 3,
      rangeMinDays: 2,
      rangeMaxDays: 5,
      wideVariation: false,
    });
    const item = result.items[0];
    expect(item).toMatchObject({
      openDays: 9,
      late: true,
      followUpStatus: 'late',
      lateLine: 'Open 9 days. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    });
    expect(item.line).toBe(
      'Invoice query to supplier — waiting on Sam since 9 days ago. Open 9 days. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    );
    expect(item.followUp).toMatchObject({ kind: 'email', ownerConfirms: true });
  });

  it('keeps an early wait quiet, including when it equals the normal time', () => {
    for (const [sinceDate, openDays] of [['2026-12-17', 2], ['2026-12-15', 4]] as const) {
      const result = buildWaitingOn({
        today: TODAY,
        records: [record({
          id: `wait-email-early-${openDays}`, title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam',
          sinceDate, createdAt: `${sinceDate}T08:00:00.000Z`,
        })],
        timing: { history: closedHistory('email', [2, 4, 5]) },
      });
      const item = result.items[0];
      expect(item.openDays).toBe(openDays);
      expect(item.late).toBe(false);
      expect(item.lateLine).toBeNull();
      expect(item.followUp).toBeNull();
      expect(item.followUpStatus).toBe('no_date');
      expect(item.line).toBe(
        `Invoice query to supplier — waiting on Sam since ${openDays === 2 ? '2 days' : '4 days'} ago. No follow-up date set.`,
      );
    }
  });

  it('uses the slower typical time when a kind has wide variation', () => {
    const timing = learnWaitTiming({ history: closedHistory('other', [2, 10, 20, 30]) });
    expect(timing.find((item) => item.kind === 'other')).toMatchObject({
      normalDays: 20,
      source: 'learned',
      sampleCount: 4,
      rangeMinDays: 2,
      rangeMaxDays: 30,
      wideVariation: true,
    });

    const notYet = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-followup-15', title: 'Chase council', kind: 'other', waitingOn: 'Council',
        sinceDate: '2026-12-04', createdAt: '2026-12-04T08:00:00.000Z',
      })],
      timing: { history: closedHistory('other', [2, 10, 20, 30]) },
    }).items[0];
    expect(notYet.openDays).toBe(15);
    expect(notYet.late).toBe(false);
    expect(notYet.lateLine).toBeNull();

    const late = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-followup-21', title: 'Chase council', kind: 'other', waitingOn: 'Council',
        sinceDate: '2026-11-28', createdAt: '2026-11-28T08:00:00.000Z',
      })],
      timing: { history: closedHistory('other', [2, 10, 20, 30]) },
    }).items[0];
    expect(late.openDays).toBe(21);
    expect(late.late).toBe(true);
    expect(late.lateLine).toBe(
      'Open 21 days. Normal for this kind is 20 days. Suggested next step: add a follow-up task.',
    );
  });

  it('lets the owner set their own normal time per kind and beats learned history', () => {
    const withOverride = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-quote-owner', title: 'Quote for Henderson', kind: 'quote', waitingOn: 'Client',
        sinceDate: '2026-12-15', createdAt: '2026-12-15T08:00:00.000Z',
      })],
      timing: { history: [], overrides: { quote: 3 } },
    });
    expect(withOverride.timing.find((item) => item.kind === 'quote')).toMatchObject({
      normalDays: 3,
      source: 'override',
      sampleCount: 0,
    });
    expect(withOverride.items[0]).toMatchObject({
      openDays: 4,
      late: true,
      lateLine: 'Open 4 days. Normal for this kind is 3 days. Suggested next step: send a quiet message.',
    });

    const slowerOverride = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email-owner', title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-13', createdAt: '2026-12-13T08:00:00.000Z',
      })],
      timing: { history: closedHistory('email', [3, 4, 5]), overrides: { email: 10 } },
    });
    expect(slowerOverride.timing.find((item) => item.kind === 'email')).toMatchObject({
      normalDays: 10,
      source: 'override',
      sampleCount: 3,
      rangeMinDays: 3,
      rangeMaxDays: 5,
    });
    expect(slowerOverride.items[0].openDays).toBe(6);
    expect(slowerOverride.items[0].late).toBe(false);

    const clearedOverride = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-email-reset', title: 'Invoice query to supplier', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-13', createdAt: '2026-12-13T08:00:00.000Z',
      })],
      timing: { history: closedHistory('email', [3, 4, 5]), overrides: {} },
    });
    expect(clearedOverride.timing.find((item) => item.kind === 'email')).toMatchObject({
      normalDays: 4,
      source: 'learned',
    });
    expect(clearedOverride.items[0].late).toBe(true);
  });
});

describe('wait timing date regressions', () => {
  it('measures closed history across a year boundary by calendar days', () => {
    const result = buildWaitingOn({
      today: '2027-01-06',
      records: [
        record({
          id: 'closed-year-1', title: 'Quote one', kind: 'quote', waitingOn: 'Client',
          sinceDate: '2026-12-31', createdAt: '2026-12-31T08:00:00.000Z',
          closedAt: '2027-01-02T09:00:00.000Z', closedReason: 'owner_closed',
        }),
        record({
          id: 'closed-year-2', title: 'Quote two', kind: 'quote', waitingOn: 'Client',
          sinceDate: '2026-12-30', createdAt: '2026-12-30T08:00:00.000Z',
          closedAt: '2027-01-02T15:00:00.000Z', closedReason: 'owner_closed',
        }),
        record({
          id: 'open-year', title: 'Quote three', kind: 'quote', waitingOn: 'Client',
          sinceDate: '2027-01-01', createdAt: '2027-01-01T08:00:00.000Z',
        }),
      ],
    });
    const quote = result.timing.find((item) => item.kind === 'quote');
    expect(quote).toMatchObject({ source: 'learned', sampleCount: 2, rangeMinDays: 2, rangeMaxDays: 3, normalDays: 3 });
    expect(result.items[0]).toMatchObject({ openDays: 5, late: true });
    expect(result.items[0].lateLine).toContain('Normal for this kind is 3 days.');
  });

  it('ignores invalid closed durations and keeps future or undated waits quiet', () => {
    const timing = learnWaitTiming({
      history: [
        { kind: 'email', days: -4 },
        { kind: 'email', days: 2 },
        { kind: 'email', days: 4 },
      ],
    });
    expect(timing.find((item) => item.kind === 'email')).toMatchObject({
      source: 'learned', sampleCount: 2, rangeMinDays: 2, rangeMaxDays: 4, normalDays: 3,
    });

    const future = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-future-email', title: 'Invoice query', kind: 'email', waitingOn: 'Sam',
        sinceDate: '2026-12-24', createdAt: '2026-12-24T08:00:00.000Z',
      })],
      timing: { history: closedHistory('email', [2, 3, 4]) },
    }).items[0];
    expect(future.openDays).toBe(-5);
    expect(future.late).toBe(false);
    expect(future.lateLine).toBeNull();

    const undated = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-undated', title: 'Awaiting answer', kind: 'email', waitingOn: 'Sam', sinceDate: null,
      })],
      timing: { history: closedHistory('email', [2, 3, 4]) },
    }).items[0];
    expect(undated.openDays).toBeNull();
    expect(undated.late).toBe(false);
    expect(undated.lateLine).toBeNull();
  });
});

const MORGAN = { key: 'name:morgan', name: 'Morgan' };
const ALEX = { key: 'name:alex', name: 'Alex' };

function personSamples(kind: WaitKind, person: { key: string; name: string }, days: number[]) {
  return days.map((value) => ({
    kind,
    days: value,
    personKey: person.key,
    personName: person.name,
  }));
}

function manyKindSamples(kind: WaitKind) {
  const base = [2, 2, 3, 3, 3, 4, 4];
  return [0, 1, 2, 3].flatMap(() => base.map((days) => ({ kind, days })));
}

describe('learning per-person follow-up timing', () => {
  it('stays quiet on defaults when the person has no history', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-default', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-11-01', createdAt: '2026-11-01T08:00:00.000Z',
      })],
      timing: { history: [], overrides: {}, personOverrides: [] },
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'kind',
        normalDays: DEFAULT_WAIT_DAYS.email, kindSource: 'default', sampleCount: 0,
        learnedDays: null, overrideDays: null,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      person: MORGAN, timingBasis: 'default', normalDays: DEFAULT_WAIT_DAYS.email,
      openDays: 48, late: false, lateLine: null, followUp: null,
    });
    expect(result.items[0].line).toBe(
      'Invoice query to Morgan — waiting on Client since 48 days ago. No follow-up date set.',
    );
  });

  it('names the contact and falls back to kind timing for a clear late wait', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-kind-late', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
      })],
      timing: { history: closedHistory('email', [2, 4, 5]) },
    });
    expect(result.timing.find((item) => item.kind === 'email')).toMatchObject({
      source: 'learned', normalDays: 4,
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'kind',
        normalDays: 4, kindSource: 'learned', sampleCount: 0,
      }),
    ]);
    const item = result.items[0];
    expect(item).toMatchObject({
      person: MORGAN, timingBasis: 'kind_learned', normalDays: 4,
      openDays: 9, late: true, followUpStatus: 'late',
      lateLine: 'Open 9 days with Morgan. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    });
    expect(item.line).toBe(
      'Invoice query to Morgan — waiting on Client since 9 days ago. Open 9 days with Morgan. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    );
    expect(item.followUp).toMatchObject({ kind: 'email', ownerConfirms: true });
  });

  it('learns a slower personal time for someone who is always slow and blends it with the kind', () => {
    const history = [
      ...manyKindSamples('email'),
      ...personSamples('email', MORGAN, [20, 21, 22, 21]),
    ];
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-morgan-slow-late', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-11-29', createdAt: '2026-11-29T08:00:00.000Z',
        }),
        record({
          id: 'wait-morgan-slow-early', title: 'Second query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-09', createdAt: '2026-12-09T08:00:00.000Z',
        }),
      ],
      timing: { history },
    });
    expect(result.timing.find((item) => item.kind === 'email')).toMatchObject({
      normalDays: 4, source: 'learned',
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'learned',
        normalDays: 18, learnedDays: 21, sampleCount: 4,
        rangeMinDays: 20, rangeMaxDays: 22, kindNormalDays: 4,
      }),
    ]);
    const late = result.items.find((item) => item.id === 'wait-morgan-slow-late')!;
    expect(late).toMatchObject({
      openDays: 20, late: true, timingBasis: 'person_learned', normalDays: 18,
      lateLine: 'Open 20 days with Morgan. Normal for Morgan is 18 days. Suggested next step: send a follow-up email.',
    });
    const early = result.items.find((item) => item.id === 'wait-morgan-slow-early')!;
    expect(early.openDays).toBe(10);
    expect(early.late).toBe(false);
    expect(early.lateLine).toBeNull();
  });

  it('does not use one or two past waits as a personal time', () => {
    const history = [
      ...manyKindSamples('email'),
      ...personSamples('email', MORGAN, [20, 22]),
    ];
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-two-past', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-11', createdAt: '2026-12-11T08:00:00.000Z',
      })],
      timing: { history },
    });
    expect(result.timing.find((item) => item.kind === 'email')).toMatchObject({ normalDays: 4 });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'kind',
        normalDays: 4, kindSource: 'learned', sampleCount: 2,
        rangeMinDays: 20, rangeMaxDays: 22, learnedDays: null,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 8, late: true, timingBasis: 'kind_learned', normalDays: 4,
      lateLine: 'Open 8 days with Morgan. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    });
  });

  it('uses an owner override for one person only and resets back to learned history', () => {
    const history = [
      ...manyKindSamples('email'),
      ...personSamples('email', MORGAN, [20, 21, 22, 23]),
    ];
    const records = [
      record({
        id: 'wait-morgan-override-early', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-11-27', createdAt: '2026-11-27T08:00:00.000Z',
      }),
      record({
        id: 'wait-morgan-override-late', title: 'Second query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-11-23', createdAt: '2026-11-23T08:00:00.000Z',
      }),
      record({
        id: 'wait-alex-kind', title: 'Query to Alex', kind: 'email', waitingOn: 'Client',
        person: ALEX, sinceDate: '2026-12-13', createdAt: '2026-12-13T08:00:00.000Z',
      }),
    ];
    const result = buildWaitingOn({
      today: TODAY,
      records,
      timing: {
        history,
        personOverrides: [{ key: MORGAN.key, name: 'Morgan', kind: 'email', normalDays: 25 }],
      },
    });
    const morgan = result.personTiming.find((item) => item.key === MORGAN.key && item.kind === 'email')!;
    expect(morgan).toMatchObject({
      source: 'override', normalDays: 25, overrideDays: 25, learnedDays: 22, sampleCount: 4,
    });
    const alex = result.personTiming.find((item) => item.key === ALEX.key && item.kind === 'email')!;
    expect(alex).toMatchObject({ source: 'kind', normalDays: 4, kindSource: 'learned', overrideDays: null });

    const early = result.items.find((item) => item.id === 'wait-morgan-override-early')!;
    expect(early).toMatchObject({
      openDays: 22, late: false, lateLine: null, timingBasis: 'person_override', normalDays: 25,
    });
    const late = result.items.find((item) => item.id === 'wait-morgan-override-late')!;
    expect(late).toMatchObject({
      openDays: 26, late: true, timingBasis: 'person_override', normalDays: 25,
      lateLine: 'Open 26 days with Morgan. Normal for Morgan is 25 days. Suggested next step: send a follow-up email.',
    });
    const alexItem = result.items.find((item) => item.id === 'wait-alex-kind')!;
    expect(alexItem).toMatchObject({
      openDays: 6, late: true, timingBasis: 'kind_learned', normalDays: 4,
      lateLine: 'Open 6 days with Alex. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    });

    const reset = buildWaitingOn({
      today: TODAY,
      records: [records[0]],
      timing: { history, personOverrides: [] },
    });
    expect(reset.personTiming[0]).toMatchObject({ key: MORGAN.key, source: 'learned', normalDays: 18 });
    expect(reset.items[0].late).toBe(true);
    expect(reset.items[0].timingBasis).toBe('person_learned');
  });

  it('uses the slower typical personal time when one person has wide variation', () => {
    const history = personSamples('other', MORGAN, [2, 10, 20, 30]);
    const early = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-wide-early', title: 'Chase council for Morgan', kind: 'other', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-04', createdAt: '2026-12-04T08:00:00.000Z',
      })],
      timing: { history },
    });
    expect(early.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'other', source: 'learned',
        normalDays: 20, learnedDays: 20, sampleCount: 4,
        rangeMinDays: 2, rangeMaxDays: 30, wideVariation: true,
      }),
    ]);
    expect(early.items[0]).toMatchObject({ openDays: 15, late: false, lateLine: null });

    const late = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-wide-late', title: 'Chase council for Morgan', kind: 'other', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-11-28', createdAt: '2026-11-28T08:00:00.000Z',
      })],
      timing: { history },
    });
    expect(late.items[0]).toMatchObject({
      openDays: 21, late: true, normalDays: 20,
      lateLine: 'Open 21 days with Morgan. Normal for Morgan is 20 days. Suggested next step: add a follow-up task.',
    });
  });

  it('falls back to kind timing and carries team person from a closed handout', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [],
      offers: [],
      evidence: {
        offers: [{
          id: 'offer-sam', title: 'Fix tap', waitingOn: 'Sam',
          person: { key: 'user:sam', name: 'Sam' },
          status: 'declined', createdAt: '2026-12-10T08:00:00.000Z', resolvedAt: '2026-12-12T09:00:00.000Z',
        }],
      },
      timing: { history: closedHistory('team_task', [2, 3, 4]) },
    });
    expect(result.closed[0]).toMatchObject({
      id: 'offer:offer-sam',
      person: { key: 'user:sam', name: 'Sam' },
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: 'user:sam', name: 'Sam', kind: 'team_task', source: 'kind', normalDays: 3,
      }),
    ]);
  });
});

describe('per-person timing date regressions', () => {
  it('measures personal history across a year boundary and keeps a future named wait quiet', () => {
    const records = [
      record({
        id: 'closed-morgan-year-1', title: 'Email one', kind: 'email', waitingOn: 'Client', person: MORGAN,
        sinceDate: '2026-12-31', createdAt: '2026-12-31T08:00:00.000Z',
        closedAt: '2027-01-03T09:00:00.000Z', closedReason: 'owner_closed',
      }),
      record({
        id: 'closed-morgan-year-2', title: 'Email two', kind: 'email', waitingOn: 'Client', person: MORGAN,
        sinceDate: '2026-12-30', createdAt: '2026-12-30T08:00:00.000Z',
        closedAt: '2027-01-02T09:00:00.000Z', closedReason: 'owner_closed',
      }),
      record({
        id: 'closed-morgan-year-3', title: 'Email three', kind: 'email', waitingOn: 'Client', person: MORGAN,
        sinceDate: '2026-12-28', createdAt: '2026-12-28T08:00:00.000Z',
        closedAt: '2027-01-02T15:00:00.000Z', closedReason: 'owner_closed',
      }),
      record({
        id: 'open-morgan-year', title: 'Email four', kind: 'email', waitingOn: 'Client', person: MORGAN,
        sinceDate: '2027-01-01', createdAt: '2027-01-01T08:00:00.000Z',
      }),
    ];
    const result = buildWaitingOn({ today: '2027-01-05', records });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'learned',
        normalDays: 3, learnedDays: 3, sampleCount: 3, rangeMinDays: 3, rangeMaxDays: 5,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 4, late: true, timingBasis: 'person_learned', normalDays: 3,
      lateLine: 'Open 4 days with Morgan. Normal for Morgan is 3 days. Suggested next step: send a follow-up email.',
    });

    const future = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'future-morgan', title: 'Email future', kind: 'email', waitingOn: 'Client', person: MORGAN,
        sinceDate: '2026-12-24', createdAt: '2026-12-24T08:00:00.000Z',
      })],
      timing: { history: personSamples('email', MORGAN, [2, 3, 4]) },
    });
    expect(future.items[0]).toMatchObject({ openDays: -5, late: false, lateLine: null });
  });
});

type DatedWait = { days: number; closedOn: string };

function datedPersonSamples(kind: WaitKind, person: { key: string; name: string }, entries: DatedWait[]) {
  return entries.map((entry) => ({
    kind,
    days: entry.days,
    closedOn: entry.closedOn,
    personKey: person.key,
    personName: person.name,
  }));
}

describe('learning recent pace changes per person', () => {
  it('moves to a faster recent time when a supplier clearly got faster', () => {
    const history = datedPersonSamples('email', MORGAN, [
      { days: 20, closedOn: '2026-02-01' },
      { days: 21, closedOn: '2026-03-01' },
      { days: 20, closedOn: '2026-04-01' },
      { days: 22, closedOn: '2026-05-01' },
      { days: 5, closedOn: '2026-11-20' },
      { days: 5, closedOn: '2026-12-01' },
      { days: 4, closedOn: '2026-12-10' },
    ]);
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-morgan-faster-late', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-11', createdAt: '2026-12-11T08:00:00.000Z',
        }),
        record({
          id: 'wait-morgan-faster-early', title: 'Second query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-15', createdAt: '2026-12-15T08:00:00.000Z',
        }),
      ],
      timing: { history },
    });
    expect(result.timing.find((item) => item.kind === 'email')).toMatchObject({
      source: 'learned', normalDays: 5, overallNormalDays: 20, recentNormalDays: 5,
      recentSampleCount: 3, trend: 'faster', recentUsed: true,
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'learned',
        normalDays: 5, learnedDays: 20, overallNormalDays: 20, recentNormalDays: 5,
        recentSampleCount: 3, trend: 'faster', recentUsed: true,
      }),
    ]);
    const late = result.items.find((item) => item.id === 'wait-morgan-faster-late')!;
    expect(late).toMatchObject({
      openDays: 8, late: true, timingBasis: 'person_learned', normalDays: 5,
      lateLine: 'Open 8 days with Morgan. Normal for Morgan is 5 days. Suggested next step: send a follow-up email.',
    });
    const early = result.items.find((item) => item.id === 'wait-morgan-faster-early')!;
    expect(early).toMatchObject({ openDays: 4, late: false, lateLine: null });
  });

  it('moves to a slower recent time when a supplier clearly got slower', () => {
    const history = datedPersonSamples('email', MORGAN, [
      ...Array.from({ length: 20 }, () => ({ days: 4, closedOn: '2025-06-01' })),
      { days: 19, closedOn: '2026-11-20' },
      { days: 20, closedOn: '2026-12-01' },
      { days: 21, closedOn: '2026-12-10' },
    ]);
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-morgan-slower-safe', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-09', createdAt: '2026-12-09T08:00:00.000Z',
        }),
        record({
          id: 'wait-morgan-slower-late', title: 'Second query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-11-28', createdAt: '2026-11-28T08:00:00.000Z',
        }),
      ],
      timing: { history },
    });
    expect(result.timing.find((item) => item.kind === 'email')).toMatchObject({
      source: 'learned', normalDays: 20, overallNormalDays: 4, recentNormalDays: 20,
      recentSampleCount: 3, trend: 'slower', recentUsed: true,
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', source: 'learned',
        normalDays: 20, learnedDays: 4, overallNormalDays: 4, recentNormalDays: 20,
        recentSampleCount: 3, trend: 'slower', recentUsed: true,
      }),
    ]);
    const safe = result.items.find((item) => item.id === 'wait-morgan-slower-safe')!;
    expect(safe).toMatchObject({ openDays: 10, late: false, lateLine: null, normalDays: 20 });
    const late = result.items.find((item) => item.id === 'wait-morgan-slower-late')!;
    expect(late).toMatchObject({
      openDays: 21, late: true, timingBasis: 'person_learned', normalDays: 20,
      lateLine: 'Open 21 days with Morgan. Normal for Morgan is 20 days. Suggested next step: send a follow-up email.',
    });
  });

  it('keeps a steady person on the same line when recent and overall agree', () => {
    const history = datedPersonSamples('email', MORGAN, [
      { days: 5, closedOn: '2026-11-01' },
      { days: 6, closedOn: '2026-11-10' },
      { days: 5, closedOn: '2026-11-20' },
      { days: 6, closedOn: '2026-11-25' },
      { days: 5, closedOn: '2026-12-01' },
      { days: 6, closedOn: '2026-12-10' },
    ]);
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-steady', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-12', createdAt: '2026-12-12T08:00:00.000Z',
      })],
      timing: { history },
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', source: 'learned',
        normalDays: 6, overallNormalDays: 6, recentNormalDays: 6,
        trend: 'steady', recentUsed: false,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 7, late: true, normalDays: 6,
      lateLine: 'Open 7 days with Morgan. Normal for Morgan is 6 days. Suggested next step: send a follow-up email.',
    });
  });

  it('does not let one odd very late wait swing the line', () => {
    const history = datedPersonSamples('email', MORGAN, [
      { days: 5, closedOn: '2026-11-01' },
      { days: 5, closedOn: '2026-11-10' },
      { days: 6, closedOn: '2026-11-20' },
      { days: 5, closedOn: '2026-12-01' },
      { days: 60, closedOn: '2026-12-18' },
    ]);
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-odd', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-11', createdAt: '2026-12-11T08:00:00.000Z',
      })],
      timing: { history },
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', source: 'learned',
        normalDays: 6, overallNormalDays: 6, recentNormalDays: 5,
        recentSampleCount: 5, trend: 'steady', recentUsed: false,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 8, late: true, normalDays: 6,
      lateLine: 'Open 8 days with Morgan. Normal for Morgan is 6 days. Suggested next step: send a follow-up email.',
    });
  });

  it('does not change the line with only one recent wait beside an old history', () => {
    const history = datedPersonSamples('email', MORGAN, [
      ...Array.from({ length: 20 }, () => ({ days: 4, closedOn: '2025-06-01' })),
      { days: 20, closedOn: '2026-12-10' },
    ]);
    const result = buildWaitingOn({
      today: TODAY,
      records: [record({
        id: 'wait-morgan-little-recent', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-13', createdAt: '2026-12-13T08:00:00.000Z',
      })],
      timing: { history },
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', source: 'learned',
        normalDays: 4, overallNormalDays: 4, recentNormalDays: 20,
        recentSampleCount: 1, trend: 'steady', recentUsed: false,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 6, late: true, normalDays: 4,
      lateLine: 'Open 6 days with Morgan. Normal for Morgan is 4 days. Suggested next step: send a follow-up email.',
    });
  });

  it('ages recent waits by calendar days across a year boundary and ignores future close dates', () => {
    const acrossYear = datedPersonSamples('email', MORGAN, [
      { days: 20, closedOn: '2026-02-01' },
      { days: 21, closedOn: '2026-03-01' },
      { days: 20, closedOn: '2026-04-01' },
      { days: 22, closedOn: '2026-05-01' },
      { days: 5, closedOn: '2026-12-20' },
      { days: 5, closedOn: '2026-12-31' },
      { days: 4, closedOn: '2027-01-05' },
    ]);
    const result = buildWaitingOn({
      today: '2027-01-10',
      records: [record({
        id: 'wait-morgan-year-recent', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2027-01-02', createdAt: '2027-01-02T08:00:00.000Z',
      })],
      timing: { history: acrossYear },
    });
    expect(result.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', source: 'learned',
        normalDays: 5, overallNormalDays: 20, recentNormalDays: 5,
        recentSampleCount: 3, trend: 'faster', recentUsed: true,
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 8, late: true, normalDays: 5,
      lateLine: 'Open 8 days with Morgan. Normal for Morgan is 5 days. Suggested next step: send a follow-up email.',
    });

    const futureClosed = datedPersonSamples('email', MORGAN, [
      ...Array.from({ length: 20 }, () => ({ days: 4, closedOn: '2025-06-01' })),
      { days: 20, closedOn: '2027-02-01' },
    ]);
    const future = buildWaitingOn({
      today: '2026-12-19',
      records: [record({
        id: 'wait-morgan-future-close', title: 'Query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-13', createdAt: '2026-12-13T08:00:00.000Z',
      })],
      timing: { history: futureClosed },
    });
    expect(future.personTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', source: 'learned',
        normalDays: 4, overallNormalDays: 4, recentNormalDays: 4,
        recentSampleCount: 0, trend: 'steady', recentUsed: false,
      }),
    ]);
    expect(future.items[0]).toMatchObject({ openDays: 6, late: true, normalDays: 4 });
  });
});

function dateBefore(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function closedWait(opts: {
  id: string;
  title?: string;
  kind: WaitKind;
  waitingOn?: string;
  person?: { key: string; name: string } | null;
  closedOn: string;
  days: number;
  closedReason: NonNullable<WaitingRecord['closedReason']>;
  followUpDefault?: WaitingRecord['followUpDefault'];
  note?: string | null;
}): WaitingRecord {
  const sinceDate = dateBefore(opts.closedOn, opts.days);
  return record({
    id: opts.id,
    title: opts.title ?? 'Closed wait',
    kind: opts.kind,
    waitingOn: opts.waitingOn ?? 'Client',
    person: opts.person ?? null,
    sinceDate,
    createdAt: `${sinceDate}T08:00:00.000Z`,
    closedAt: `${opts.closedOn}T09:00:00.000Z`,
    closedReason: opts.closedReason,
    followUpDefault: opts.followUpDefault ?? null,
    note: opts.note ?? null,
  });
}

describe('learning follow-up routes from real closes', () => {
  it('stays quiet when there is no route history', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        closedWait({ id: 'closed-no-route', kind: 'email', person: MORGAN, closedOn: '2026-11-20', days: 4, closedReason: 'owner_closed' }),
        record({
          id: 'wait-no-route', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
        }),
      ],
    });
    expect(result.closed[0].route).toBeNull();
    expect(result.routeTiming.find((item) => item.kind === 'email')).toMatchObject({
      route: null, source: 'none', sampleCount: 0,
    });
    expect(result.items[0]).toMatchObject({
      late: true, routeSuggestion: null, followUp: { kind: 'email' },
      lateLine: 'Open 9 days with Morgan. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    });
  });

  it('learns email for a client who answers email only', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        closedWait({ id: 'closed-morgan-email-1', kind: 'email', person: MORGAN, closedOn: '2026-11-10', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-morgan-email-2', kind: 'email', person: MORGAN, closedOn: '2026-11-25', days: 4, closedReason: 'reply_email' }),
        record({
          id: 'wait-morgan-email-route', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
        }),
      ],
    });
    expect(result.routeTiming.find((item) => item.kind === 'email')).toMatchObject({
      route: 'email', source: 'learned', sampleCount: 2,
      routeCounts: { email: 2 },
    });
    expect(result.personRouteTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email', route: 'email', source: 'learned', sampleCount: 2, kindRoute: 'email',
      }),
    ]);
    const item = result.items[0];
    expect(item).toMatchObject({
      late: true, followUp: { kind: 'email', label: 'Email draft', ownerConfirms: true },
      routeSuggestion: {
        route: 'email', label: 'Email', source: 'person_learned', sampleCount: 2, ownerConfirms: true,
        reason: 'Morgan answers email, not tasks.', nextStep: 'send a follow-up email.',
      },
      lateLine: 'Open 9 days with Morgan. Normal for this kind is 4 days. Morgan answers email, not tasks. Suggested next step: send a follow-up email.',
    });
  });

  it('learns tasks for a team member who answers tasks only', () => {
    const SAM = { key: 'user:sam', name: 'Sam' };
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        closedWait({ id: 'closed-sam-task-1', title: 'Fix tap one', kind: 'team_task', waitingOn: 'Sam', person: SAM, closedOn: '2026-11-10', days: 3, closedReason: 'team_task_accepted' }),
        closedWait({ id: 'closed-sam-task-2', title: 'Fix tap two', kind: 'team_task', waitingOn: 'Sam', person: SAM, closedOn: '2026-11-25', days: 3, closedReason: 'team_task_completed' }),
        record({
          id: 'wait-sam-task-route', title: 'Fix tap three', kind: 'team_task', waitingOn: 'Sam',
          person: SAM, sinceDate: '2026-12-13', createdAt: '2026-12-13T08:00:00.000Z',
        }),
      ],
    });
    expect(result.personRouteTiming).toEqual([
      expect.objectContaining({
        key: SAM.key, name: 'Sam', kind: 'team_task', route: 'task', source: 'learned', sampleCount: 2, kindRoute: 'task',
      }),
    ]);
    expect(result.items[0]).toMatchObject({
      openDays: 6, late: true,
      followUp: { kind: 'task', label: 'Task suggestion', ownerConfirms: true },
      routeSuggestion: {
        route: 'task', label: 'Team task or message', source: 'person_learned', sampleCount: 2, ownerConfirms: true,
        reason: 'Sam answers tasks, not email.', nextStep: 'add a follow-up task.',
      },
      lateLine: 'Open 6 days with Sam. Normal for this kind is 3 days. Sam answers tasks, not email. Suggested next step: add a follow-up task.',
    });
  });

  it('stays quiet when the routes are mixed with no clear winner', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        closedWait({ id: 'closed-mix-email-1', kind: 'email', person: MORGAN, closedOn: '2026-11-05', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-mix-email-2', kind: 'email', person: MORGAN, closedOn: '2026-11-10', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-mix-task-1', kind: 'email', person: MORGAN, closedOn: '2026-11-15', days: 4, closedReason: 'owner_closed', followUpDefault: 'task' }),
        closedWait({ id: 'closed-mix-task-2', kind: 'email', person: MORGAN, closedOn: '2026-11-20', days: 4, closedReason: 'owner_closed', followUpDefault: 'message' }),
        record({
          id: 'wait-mix-route', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
        }),
      ],
    });
    expect(result.routeTiming.find((item) => item.kind === 'email')).toMatchObject({
      route: null, source: 'none', sampleCount: 4, routeCounts: { email: 2, task: 2 },
    });
    expect(result.personRouteTiming).toEqual([
      expect.objectContaining({ key: MORGAN.key, kind: 'email', route: null, source: 'none', sampleCount: 4 }),
    ]);
    expect(result.items[0]).toMatchObject({
      late: true, routeSuggestion: null, followUp: { kind: 'email' },
      lateLine: 'Open 9 days with Morgan. Normal for Morgan is 4 days. Suggested next step: send a follow-up email.',
    });
  });

  it('moves to the route that still works when an old route stopped working recently', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        closedWait({ id: 'closed-old-email-1', kind: 'email', person: MORGAN, closedOn: '2026-02-01', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-old-email-2', kind: 'email', person: MORGAN, closedOn: '2026-03-01', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-old-email-3', kind: 'email', person: MORGAN, closedOn: '2026-04-01', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-new-task-1', kind: 'email', person: MORGAN, closedOn: '2026-11-20', days: 4, closedReason: 'owner_closed', followUpDefault: 'task' }),
        closedWait({ id: 'closed-new-task-2', kind: 'email', person: MORGAN, closedOn: '2026-12-10', days: 4, closedReason: 'owner_closed', followUpDefault: 'task' }),
        record({
          id: 'wait-route-changed', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
        }),
      ],
    });
    expect(result.routeTiming.find((item) => item.kind === 'email')).toMatchObject({
      route: 'task', source: 'learned', sampleCount: 5, routeCounts: { email: 3, task: 2 }, recentSampleCount: 2,
    });
    expect(result.personRouteTiming).toEqual([
      expect.objectContaining({ key: MORGAN.key, kind: 'email', route: 'task', source: 'learned', sampleCount: 5, recentSampleCount: 2 }),
    ]);
    expect(result.items[0]).toMatchObject({
      late: true, followUp: { kind: 'task' },
      routeSuggestion: {
        route: 'task', source: 'person_learned', reason: 'Morgan answers tasks, not email.', nextStep: 'add a follow-up task.',
      },
      lateLine: 'Open 9 days with Morgan. Normal for Morgan is 4 days. Morgan answers tasks, not email. Suggested next step: add a follow-up task.',
    });
  });

  it('uses an owner correction for one person and resets back to learned history', () => {
    const records = [
      closedWait({ id: 'closed-call-email-1', kind: 'email', person: MORGAN, closedOn: '2026-11-10', days: 4, closedReason: 'reply_email' }),
      closedWait({ id: 'closed-call-email-2', kind: 'email', person: MORGAN, closedOn: '2026-11-25', days: 4, closedReason: 'reply_email' }),
      record({
        id: 'wait-corrected-route', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
        person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
      }),
    ];
    const corrected = buildWaitingOn({
      today: TODAY,
      records,
      timing: { personRouteOverrides: [{ key: MORGAN.key, name: 'Morgan', kind: 'email', route: 'call' }] },
    });
    expect(corrected.personRouteTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', route: 'call', source: 'override', overrideRoute: 'call', sampleCount: 2, kindRoute: 'email',
      }),
    ]);
    expect(corrected.items[0]).toMatchObject({
      late: true, followUp: { kind: 'call', label: 'Call suggestion', callText: 'Call Morgan about Invoice query to Morgan.', ownerConfirms: true },
      routeSuggestion: {
        route: 'call', label: 'Phone call', source: 'person_override', sampleCount: 2, ownerConfirms: true,
        reason: 'Morgan answers phone calls.', nextStep: 'call them.',
      },
      lateLine: 'Open 9 days with Morgan. Normal for this kind is 4 days. Morgan answers phone calls. Suggested next step: call them.',
    });

    const reset = buildWaitingOn({ today: TODAY, records });
    expect(reset.personRouteTiming).toEqual([
      expect.objectContaining({ key: MORGAN.key, kind: 'email', route: 'email', source: 'learned', overrideRoute: null }),
    ]);
    expect(reset.items[0]).toMatchObject({
      routeSuggestion: { route: 'email', source: 'person_learned', reason: 'Morgan answers email, not tasks.' },
    });
  });

  it('reads phone call notes and meeting closes as routes', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        closedWait({ id: 'closed-call-note', kind: 'quote', person: MORGAN, closedOn: '2026-11-10', days: 4, closedReason: 'owner_closed', note: 'Called Morgan and got the answer.' }),
        closedWait({ id: 'closed-meeting', title: 'Site measure', kind: 'meeting_ask', person: ALEX, waitingOn: 'Alex', closedOn: '2026-11-20', days: 4, closedReason: 'meeting_completed' }),
      ],
    });
    expect(result.closed.map((item) => item.route)).toEqual(['meeting', 'call']);
    expect(result.routeTiming.find((item) => item.kind === 'quote')).toMatchObject({
      route: null, sampleCount: 1, source: 'none', routeCounts: { call: 1 },
    });
    expect(result.routeTiming.find((item) => item.kind === 'meeting_ask')).toMatchObject({
      route: null, sampleCount: 1, source: 'none', routeCounts: { meeting: 1 },
    });
    const both = buildWaitingOn({
      today: TODAY,
      timing: {
        routeHistory: [
          { kind: 'quote', route: 'call', closedOn: '2026-11-10' },
          { kind: 'quote', route: 'call', closedOn: '2026-11-20' },
          { kind: 'meeting_ask', route: 'meeting', closedOn: '2026-11-10' },
          { kind: 'meeting_ask', route: 'meeting', closedOn: '2026-11-20' },
        ],
      },
    });
    expect(both.routeTiming.find((item) => item.kind === 'quote')).toMatchObject({ route: 'call', source: 'learned' });
    expect(both.routeTiming.find((item) => item.kind === 'meeting_ask')).toMatchObject({ route: 'meeting', source: 'learned' });
  });

  it('ages route history by calendar days across a year boundary and ignores future closes for recent evidence', () => {
    const result = buildWaitingOn({
      today: '2027-01-10',
      records: [
        closedWait({ id: 'closed-year-route-old-1', kind: 'email', person: MORGAN, closedOn: '2026-02-01', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-year-route-old-2', kind: 'email', person: MORGAN, closedOn: '2026-03-01', days: 4, closedReason: 'reply_email' }),
        closedWait({ id: 'closed-year-route-new-1', kind: 'email', person: MORGAN, closedOn: '2026-12-31', days: 4, closedReason: 'owner_closed', followUpDefault: 'task' }),
        closedWait({ id: 'closed-year-route-new-2', kind: 'email', person: MORGAN, closedOn: '2027-01-05', days: 4, closedReason: 'owner_closed', followUpDefault: 'task' }),
      ],
    });
    expect(result.routeTiming.find((item) => item.kind === 'email')).toMatchObject({
      route: 'task', sampleCount: 4, routeCounts: { email: 2, task: 2 }, recentSampleCount: 2,
    });

    const future = buildWaitingOn({
      today: '2026-12-19',
      records: [
        record({
          id: 'wait-future-route', title: 'Invoice query to Morgan', kind: 'email', waitingOn: 'Client',
          person: MORGAN, sinceDate: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z',
        }),
      ],
      timing: {
        history: closedHistory('email', [4, 4]),
        routeHistory: [
          { kind: 'email', route: 'email', closedOn: '2026-11-01', personKey: MORGAN.key, personName: MORGAN.name },
          { kind: 'email', route: 'email', closedOn: '2026-11-10', personKey: MORGAN.key, personName: MORGAN.name },
          { kind: 'email', route: 'task', closedOn: '2027-02-01', personKey: MORGAN.key, personName: MORGAN.name },
        ],
      },
    });
    const futureTiming = future.routeTiming.find((item) => item.kind === 'email');
    expect(futureTiming).toMatchObject({ route: 'email', recentSampleCount: 2 });
    expect(future.items[0].routeSuggestion).toMatchObject({ route: 'email', reason: 'Morgan answers email, not tasks.' });
  });
});

function timedClosedWait(opts: {
  id: string;
  kind: WaitKind;
  waitingOn?: string;
  person?: { key: string; name: string } | null;
  closedAt: string;
  days?: number;
  closedReason?: NonNullable<WaitingRecord['closedReason']>;
}): WaitingRecord {
  const days = opts.days ?? 4;
  const closedDate = opts.closedAt.slice(0, 10);
  const sinceDate = dateBefore(closedDate, days);
  return record({
    id: opts.id,
    title: 'Closed wait',
    kind: opts.kind,
    waitingOn: opts.waitingOn ?? 'Client',
    person: opts.person ?? null,
    sinceDate,
    createdAt: `${sinceDate}T00:00:00.000Z`,
    closedAt: opts.closedAt,
    closedReason: opts.closedReason ?? 'owner_closed',
  });
}

function openMorganWait(id = 'wait-window-open', sinceDate = '2026-12-05'): WaitingRecord {
  return record({
    id,
    title: 'Invoice query to Morgan',
    kind: 'email',
    waitingOn: 'Client',
    person: MORGAN,
    sinceDate,
    createdAt: `${sinceDate}T08:00:00.000Z`,
  });
}

function unsentAsk(opts: {
  id: string;
  title?: string;
  kind?: WaitKind;
  waitingOn?: string;
  person?: { key: string; name: string } | null;
  seenAt?: string | null;
  confirmedAt?: string | null;
}): WaitingRecord {
  return record({
    id: opts.id,
    title: opts.title ?? 'Quote for Henderson',
    kind: opts.kind ?? 'quote',
    waitingOn: opts.waitingOn ?? 'Client',
    person: opts.person ?? null,
    sinceDate: null,
    createdAt: '2026-12-14T08:00:00.000Z',
    askWindowSeenAt: opts.seenAt ?? null,
    askWindowConfirmedAt: opts.confirmedAt ?? null,
  });
}

describe('learning best quiet reply windows', () => {
  it('stays quiet with no reply-window history', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [openMorganWait('wait-window-open', '2026-12-10')],
      timing: { history: closedHistory('email', [4, 4]) },
    });
    expect(result.windowTiming.find((item) => item.kind === 'email')).toMatchObject({
      slot: null, source: 'none', sampleCount: 0,
    });
    expect(result.personWindowTiming).toEqual([
      expect.objectContaining({ key: MORGAN.key, kind: 'email', slot: null, source: 'none' }),
    ]);
    expect(result.items[0]).toMatchObject({
      late: true, windowSuggestion: null,
      lateLine: 'Open 9 days with Morgan. Normal for this kind is 4 days. Suggested next step: send a follow-up email.',
    });
  });

  it('suggests the next quiet morning for a clear morning replier', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T06:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-morning-1', kind: 'email', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
        timedClosedWait({ id: 'closed-morning-2', kind: 'email', person: MORGAN, closedAt: '2026-12-09T09:30:00+13:00' }),
        timedClosedWait({ id: 'closed-morning-3', kind: 'email', person: MORGAN, closedAt: '2026-12-10T10:00:00+13:00' }),
        openMorganWait(),
      ],
    });
    expect(result.windowTiming.find((item) => item.kind === 'email')).toMatchObject({
      slot: 'morning', weekday: null, weekdaysOnly: true, source: 'learned', sampleCount: 3,
    });
    expect(result.personWindowTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, name: 'Morgan', kind: 'email',
        slot: 'morning', weekday: null, weekdaysOnly: true, source: 'learned', sampleCount: 3,
      }),
    ]);
    expect(result.items[0].windowSuggestion).toMatchObject({
      weekday: 1, slot: 'morning', label: 'Monday morning',
      reason: 'Monday morning, when Morgan usually replies.',
      source: 'person_learned', sampleCount: 3, ownerConfirms: true,
      startDate: '2026-12-14', startMinute: 420, endMinute: 720,
    });
    expect(result.items[0].lateLine).toBe(
      'Open 9 days with Morgan. Normal for Morgan is 4 days. Monday morning, when Morgan usually replies. Suggested next step: send a follow-up email.',
    );
  });

  it('suggests Tuesday morning for a clear Tuesday replier', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T08:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-tuesday-1', kind: 'email', person: MORGAN, closedAt: '2026-11-24T09:00:00+13:00' }),
        timedClosedWait({ id: 'closed-tuesday-2', kind: 'email', person: MORGAN, closedAt: '2026-12-01T09:10:00+13:00' }),
        timedClosedWait({ id: 'closed-tuesday-3', kind: 'email', person: MORGAN, closedAt: '2026-12-08T09:20:00+13:00' }),
        openMorganWait(),
      ],
    });
    expect(result.personWindowTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', slot: 'morning', weekday: 2, weekdaysOnly: true, source: 'learned', sampleCount: 3,
      }),
    ]);
    expect(result.items[0].windowSuggestion).toMatchObject({
      weekday: 2, slot: 'morning', label: 'Tuesday morning',
      reason: 'Tuesday morning, when Morgan usually replies.',
      startDate: '2026-12-15', startMinute: 420,
    });
  });

  it('stays quiet when reply times are spread out', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T08:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-wide-1', kind: 'email', person: MORGAN, closedAt: '2026-12-07T09:00:00+13:00' }),
        timedClosedWait({ id: 'closed-wide-2', kind: 'email', person: MORGAN, closedAt: '2026-12-08T13:00:00+13:00' }),
        timedClosedWait({ id: 'closed-wide-3', kind: 'email', person: MORGAN, closedAt: '2026-12-09T18:00:00+13:00' }),
        timedClosedWait({ id: 'closed-wide-4', kind: 'email', person: MORGAN, closedAt: '2026-12-10T10:00:00+13:00' }),
        openMorganWait(),
      ],
    });
    expect(result.windowTiming.find((item) => item.kind === 'email')).toMatchObject({
      slot: null, source: 'none', sampleCount: 4,
    });
    expect(result.items[0]).toMatchObject({
      late: true, windowSuggestion: null,
      lateLine: 'Open 9 days with Morgan. Normal for Morgan is 4 days. Suggested next step: send a follow-up email.',
    });
  });

  it('pushes a window that already passed today to the next good day', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T13:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-passed-1', kind: 'email', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
        timedClosedWait({ id: 'closed-passed-2', kind: 'email', person: MORGAN, closedAt: '2026-12-09T09:30:00+13:00' }),
        timedClosedWait({ id: 'closed-passed-3', kind: 'email', person: MORGAN, closedAt: '2026-12-10T10:00:00+13:00' }),
        openMorganWait(),
      ],
    });
    expect(result.items[0].windowSuggestion).toMatchObject({
      weekday: 2, slot: 'morning', label: 'Tuesday morning', startDate: '2026-12-15',
      reason: 'Tuesday morning, when Morgan usually replies.',
    });
  });

  it('skips the weekend for a person who does not answer then', () => {
    const result = buildWaitingOn({
      today: '2026-12-18',
      now: '2026-12-18T13:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-weekend-1', kind: 'email', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
        timedClosedWait({ id: 'closed-weekend-2', kind: 'email', person: MORGAN, closedAt: '2026-12-09T09:15:00+13:00' }),
        timedClosedWait({ id: 'closed-weekend-3', kind: 'email', person: MORGAN, closedAt: '2026-12-10T09:30:00+13:00' }),
        openMorganWait(),
      ],
    });
    expect(result.personWindowTiming).toEqual([
      expect.objectContaining({ slot: 'morning', weekday: null, weekdaysOnly: true }),
    ]);
    expect(result.items[0].windowSuggestion).toMatchObject({
      weekday: 1, slot: 'morning', label: 'Monday morning', startDate: '2026-12-21',
      reason: 'Monday morning, when Morgan usually replies.',
    });
  });

  it('uses an owner window over learned history and resets back to the learned window', () => {
    const records = [
      timedClosedWait({ id: 'closed-owner-window-1', kind: 'email', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
      timedClosedWait({ id: 'closed-owner-window-2', kind: 'email', person: MORGAN, closedAt: '2026-12-09T09:15:00+13:00' }),
      timedClosedWait({ id: 'closed-owner-window-3', kind: 'email', person: MORGAN, closedAt: '2026-12-10T09:30:00+13:00' }),
      openMorganWait(),
    ];
    const overridden = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T06:00:00+13:00',
      records,
      timing: {
        personWindowOverrides: [{ key: MORGAN.key, name: 'Morgan', kind: 'email', weekday: 2, slot: 'afternoon' }],
      },
    });
    expect(overridden.personWindowTiming).toEqual([
      expect.objectContaining({
        key: MORGAN.key, kind: 'email', slot: 'afternoon', weekday: 2, source: 'override',
        overrideWeekday: 2, overrideSlot: 'afternoon', sampleCount: 3,
      }),
    ]);
    expect(overridden.items[0].windowSuggestion).toMatchObject({
      weekday: 2, slot: 'afternoon', label: 'Tuesday afternoon',
      reason: 'Your chosen window is Tuesday afternoon.', source: 'person_override',
      startDate: '2026-12-15', startMinute: 720, endMinute: 1020,
    });

    const reset = buildWaitingOn({ today: '2026-12-14', now: '2026-12-14T06:00:00+13:00', records });
    expect(reset.personWindowTiming).toEqual([
      expect.objectContaining({ key: MORGAN.key, kind: 'email', slot: 'morning', source: 'learned' }),
    ]);
    expect(reset.items[0].windowSuggestion).toMatchObject({
      slot: 'morning', label: 'Monday morning', reason: 'Monday morning, when Morgan usually replies.', source: 'person_learned',
    });
  });

  it('never learns a night window but allows an owner-set night window', () => {
    const records = [
      timedClosedWait({ id: 'closed-night-1', kind: 'email', person: MORGAN, closedAt: '2026-12-08T21:00:00+13:00' }),
      timedClosedWait({ id: 'closed-night-2', kind: 'email', person: MORGAN, closedAt: '2026-12-09T21:30:00+13:00' }),
      timedClosedWait({ id: 'closed-night-3', kind: 'email', person: MORGAN, closedAt: '2026-12-10T22:00:00+13:00' }),
      openMorganWait(),
    ];
    const learned = buildWaitingOn({ today: '2026-12-14', now: '2026-12-14T08:00:00+13:00', records });
    expect(learned.windowTiming.find((item) => item.kind === 'email')).toMatchObject({ slot: null, source: 'none' });
    expect(learned.items[0].windowSuggestion).toBeNull();

    const owned = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T08:00:00+13:00',
      records,
      timing: {
        personWindowOverrides: [{ key: MORGAN.key, name: 'Morgan', kind: 'email', weekday: null, slot: 'night' }],
      },
    });
    expect(owned.items[0].windowSuggestion).toMatchObject({
      weekday: 1, slot: 'night', label: 'Monday night',
      reason: 'Your chosen window is Monday night.', source: 'person_override',
      startDate: '2026-12-14', startMinute: 1200,
    });
  });

  it('reads NZ close times across UTC dates and daylight saving, then pushes across a year boundary', () => {
    const acrossDst = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T08:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-dst-1', kind: 'email', person: MORGAN, closedAt: '2026-06-01T21:00:00.000Z' }),
        timedClosedWait({ id: 'closed-dst-2', kind: 'email', person: MORGAN, closedAt: '2026-11-30T20:00:00.000Z' }),
        timedClosedWait({ id: 'closed-dst-3', kind: 'email', person: MORGAN, closedAt: '2026-12-07T20:15:00.000Z' }),
        openMorganWait(),
      ],
    });
    expect(acrossDst.personWindowTiming).toEqual([
      expect.objectContaining({ slot: 'morning', weekday: 2, weekdaysOnly: true, source: 'learned' }),
    ]);
    expect(acrossDst.items[0].windowSuggestion).toMatchObject({
      weekday: 2, label: 'Tuesday morning', startDate: '2026-12-15',
    });

    const acrossYear = buildWaitingOn({
      today: '2026-12-31',
      now: '2026-12-31T13:00:00+13:00',
      records: [
        timedClosedWait({ id: 'closed-year-window-1', kind: 'email', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
        timedClosedWait({ id: 'closed-year-window-2', kind: 'email', person: MORGAN, closedAt: '2026-12-09T09:15:00+13:00' }),
        timedClosedWait({ id: 'closed-year-window-3', kind: 'email', person: MORGAN, closedAt: '2026-12-10T09:30:00+13:00' }),
        openMorganWait(),
      ],
    });
    expect(acrossYear.items[0].windowSuggestion).toMatchObject({
      weekday: 5, slot: 'morning', label: 'Friday morning', startDate: '2027-01-01',
    });
  });
});

describe('quiet window suggestion for a new ask ready to go out', () => {
  const tuesdayQuoteCloses = [
    timedClosedWait({ id: 'ask-close-1', kind: 'quote', person: MORGAN, closedAt: '2026-11-24T09:00:00+13:00' }),
    timedClosedWait({ id: 'ask-close-2', kind: 'quote', person: MORGAN, closedAt: '2026-12-01T09:10:00+13:00' }),
    timedClosedWait({ id: 'ask-close-3', kind: 'quote', person: MORGAN, closedAt: '2026-12-08T09:20:00+13:00' }),
  ];

  it('stays quiet with no history for the person or kind', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T06:00:00+13:00',
      records: [unsentAsk({ id: 'ask-quote', person: MORGAN })],
    });
    expect(result.askSuggestion).toBeNull();
  });

  it('picks the learned window for a new ask and says why in plain words', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T06:00:00+13:00',
      records: [
        ...tuesdayQuoteCloses,
        unsentAsk({
          id: 'ask-quote', title: 'Quote for Henderson', kind: 'quote',
          waitingOn: 'Client', person: MORGAN,
        }),
      ],
    });
    expect(result.askSuggestion).toMatchObject({
      waitId: 'ask-quote', personName: 'Morgan', kind: 'quote', ask: 'Quote for Henderson',
      weekday: 2, slot: 'morning', label: 'Tuesday morning',
      reason: 'Morgan answers on Tuesday mornings.',
      nextStep: 'send it then', source: 'person_learned', sampleCount: 3,
      ownerConfirms: true, startDate: '2026-12-15', startMinute: 420, endMinute: 720,
      line: 'For Morgan: Quote for Henderson. Suggested window: Tuesday morning. Next step: send it then.',
    });
  });

  it('stays quiet when the window is already now, and pushes a passed window', () => {
    const records = [
      ...tuesdayQuoteCloses,
      unsentAsk({ id: 'ask-quote', title: 'Quote for Henderson', person: MORGAN }),
    ];
    const now = buildWaitingOn({ today: '2026-12-15', now: '2026-12-15T09:00:00+13:00', records });
    expect(now.askSuggestion).toBeNull();

    const before = buildWaitingOn({ today: '2026-12-15', now: '2026-12-15T06:00:00+13:00', records });
    expect(before.askSuggestion).toMatchObject({ label: 'Tuesday morning', startDate: '2026-12-15' });

    const passed = buildWaitingOn({ today: '2026-12-15', now: '2026-12-15T13:00:00+13:00', records });
    expect(passed.askSuggestion).toMatchObject({ label: 'Tuesday morning', startDate: '2026-12-22' });
  });

  it('shows the same ask only once and never shows more than one ask', () => {
    const base = [...tuesdayQuoteCloses, unsentAsk({ id: 'ask-a', title: 'Quote A', person: MORGAN })];
    const first = buildWaitingOn({ today: '2026-12-14', now: '2026-12-14T06:00:00+13:00', records: base });
    expect(first.askSuggestion?.waitId).toBe('ask-a');

    const seen = buildWaitingOn({
      today: '2026-12-14', now: '2026-12-14T06:00:00+13:00',
      records: [...tuesdayQuoteCloses, unsentAsk({ id: 'ask-a', person: MORGAN, seenAt: '2026-12-14T05:00:00.000Z' })],
    });
    expect(seen.askSuggestion).toBeNull();

    const confirmed = buildWaitingOn({
      today: '2026-12-14', now: '2026-12-14T06:00:00+13:00',
      records: [...tuesdayQuoteCloses, unsentAsk({ id: 'ask-a', person: MORGAN, confirmedAt: '2026-12-14T05:00:00.000Z' })],
    });
    expect(confirmed.askSuggestion).toBeNull();

    const many = buildWaitingOn({
      today: '2026-12-14', now: '2026-12-14T06:00:00+13:00',
      records: [
        ...tuesdayQuoteCloses,
        unsentAsk({ id: 'ask-b', title: 'Quote B', person: MORGAN }),
        unsentAsk({ id: 'ask-a', title: 'Quote A', person: MORGAN }),
      ],
    });
    expect(many.askSuggestion?.waitId).toBe('ask-a');
  });

  it('skips the weekend for a new ask and uses the next weekday morning', () => {
    const result = buildWaitingOn({
      today: '2026-12-18',
      now: '2026-12-18T13:00:00+13:00',
      records: [
        timedClosedWait({ id: 'ask-weekday-1', kind: 'quote', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
        timedClosedWait({ id: 'ask-weekday-2', kind: 'quote', person: MORGAN, closedAt: '2026-12-09T09:15:00+13:00' }),
        timedClosedWait({ id: 'ask-weekday-3', kind: 'quote', person: MORGAN, closedAt: '2026-12-10T09:30:00+13:00' }),
        unsentAsk({ id: 'ask-weekend', person: MORGAN }),
      ],
    });
    expect(result.askSuggestion).toMatchObject({
      weekday: 1, slot: 'morning', label: 'Monday morning',
      reason: 'Morgan answers in the morning.',
      startDate: '2026-12-21',
    });
  });

  it('uses an owner window for a new ask', () => {
    const result = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T06:00:00+13:00',
      records: [...tuesdayQuoteCloses, unsentAsk({ id: 'ask-owner', person: MORGAN })],
      timing: {
        personWindowOverrides: [{ key: MORGAN.key, name: 'Morgan', kind: 'quote', weekday: 2, slot: 'afternoon' }],
      },
    });
    expect(result.askSuggestion).toMatchObject({
      weekday: 2, slot: 'afternoon', label: 'Tuesday afternoon',
      reason: 'Your chosen window is Tuesday afternoon.', source: 'person_override',
      startDate: '2026-12-15', startMinute: 720, endMinute: 1020,
    });
  });

  it('reads NZ close times across UTC dates and DST and pushes a new ask across a year boundary', () => {
    const acrossDst = buildWaitingOn({
      today: '2026-12-14',
      now: '2026-12-14T06:00:00+13:00',
      records: [
        timedClosedWait({ id: 'ask-dst-1', kind: 'quote', person: MORGAN, closedAt: '2026-06-01T21:00:00.000Z' }),
        timedClosedWait({ id: 'ask-dst-2', kind: 'quote', person: MORGAN, closedAt: '2026-11-30T20:00:00.000Z' }),
        timedClosedWait({ id: 'ask-dst-3', kind: 'quote', person: MORGAN, closedAt: '2026-12-07T20:15:00.000Z' }),
        unsentAsk({ id: 'ask-dst', person: MORGAN }),
      ],
    });
    expect(acrossDst.askSuggestion).toMatchObject({
      weekday: 2, slot: 'morning', label: 'Tuesday morning',
      reason: 'Morgan answers on Tuesday mornings.',
      startDate: '2026-12-15',
    });

    const acrossYear = buildWaitingOn({
      today: '2026-12-31',
      now: '2026-12-31T13:00:00+13:00',
      records: [
        timedClosedWait({ id: 'ask-year-1', kind: 'quote', person: MORGAN, closedAt: '2026-12-08T09:00:00+13:00' }),
        timedClosedWait({ id: 'ask-year-2', kind: 'quote', person: MORGAN, closedAt: '2026-12-09T09:15:00+13:00' }),
        timedClosedWait({ id: 'ask-year-3', kind: 'quote', person: MORGAN, closedAt: '2026-12-10T09:30:00+13:00' }),
        unsentAsk({ id: 'ask-year', person: MORGAN }),
      ],
    });
    expect(acrossYear.askSuggestion).toMatchObject({
      weekday: 5, slot: 'morning', label: 'Friday morning', startDate: '2027-01-01',
    });
  });
});
