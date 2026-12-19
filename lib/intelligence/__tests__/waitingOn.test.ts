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
