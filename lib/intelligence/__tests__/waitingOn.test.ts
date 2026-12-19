import { describe, expect, it } from 'vitest';
import {
  buildWaitingOn,
  calendarDaysBetween,
  parseWaitDate,
  type InferredAssignment,
  type InferredOffer,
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
