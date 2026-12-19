/**
 * Waiting-on and follow-up reading.
 *
 * One deterministic path for the Waiting screen, the waiting API and the
 * read-only MCP tool. It builds on the shared NZ date parser and the short
 * date label from dayIntelligence. It never invents a date, never invents a
 * follow-up time limit and never writes. A follow-up is suggested only when
 * the stored data has a follow-up date that is due. The owner confirms any
 * task, email draft or message.
 */

import { findNzDateTimes } from '@/lib/capture/nzDateTime';
import { shortDateLabel } from '@/lib/intelligence/dayIntelligence';

export type WaitKind = 'quote' | 'email' | 'team_task' | 'meeting_ask' | 'other';
export type FollowUpKind = 'task' | 'email' | 'message';
export type WaitSourceType = 'job' | 'task' | 'meeting' | 'offer' | 'assignment' | 'other';

export const WAIT_KINDS: WaitKind[] = ['quote', 'email', 'team_task', 'meeting_ask', 'other'];
export const FOLLOW_UP_KINDS: FollowUpKind[] = ['task', 'email', 'message'];
export const WAIT_SOURCE_TYPES: WaitSourceType[] = ['job', 'task', 'meeting', 'offer', 'assignment', 'other'];

export type WaitingRecord = {
  id: string;
  title: string;
  kind: WaitKind;
  waitingOn: string;
  sinceDate: string | null;
  followUpOn: string | null;
  followUpDefault: FollowUpKind | null;
  note: string | null;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  followUpTaskId: string | null;
  resolvedAt: string | null;
  createdAt: string;
};

export type InferredOffer = {
  id: string;
  title: string;
  waitingOn: string;
  sinceDate: string;
  /** pending = waiting for the teammate to answer; accepted = pushed task still open. */
  offerState: 'pending' | 'accepted';
};

export type InferredAssignment = {
  id: string;
  kind: 'job' | 'meeting';
  title: string;
  waitingOn: string;
  sinceDate: string;
};

export type FollowUpSuggestion =
  | {
      kind: 'task';
      label: string;
      taskText: string;
      ownerConfirms: true;
    }
  | {
      kind: 'email';
      label: string;
      subject: string;
      body: string;
      ownerConfirms: true;
    }
  | {
      kind: 'message';
      label: string;
      text: string;
      ownerConfirms: true;
    };

export type WaitingItem = {
  id: string;
  recorded: boolean;
  kind: WaitKind;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  title: string;
  waitingOn: string;
  sinceDate: string | null;
  sinceLabel: string;
  followUpOn: string | null;
  followUpStatus: 'due' | 'scheduled' | 'no_date';
  nextStep: string;
  /** One plain line for the screen and an agent: no guilt and no inflated count. */
  line: string;
  /** Suggested follow-up only when the stored follow-up date is due. Owner confirms. */
  followUp: FollowUpSuggestion | null;
  note: string | null;
};

export type WaitingOnResult = {
  /** The single plain summary line. */
  line: string;
  items: WaitingItem[];
  /** True when the data holds no open wait. */
  empty: boolean;
  /** Date the reading used for relative wording, YYYY-MM-DD. */
  today: string;
};

export type BuildWaitingOnInput = {
  today: string;
  records?: WaitingRecord[];
  offers?: InferredOffer[];
  assignments?: InferredAssignment[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoParts(iso: string): { y: number; m: number; d: number } | null {
  if (!ISO_DATE.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** Whole calendar days from `fromIso` to `toIso`. Date-only, no DST drift. */
export function calendarDaysBetween(fromIso: string, toIso: string): number | null {
  const from = parseIsoParts(fromIso);
  const to = parseIsoParts(toIso);
  if (!from || !to) return null;
  return Math.round((Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 86400000);
}

export type ParsedWaitDate = {
  date: string | null;
  /** none = no text was given; no_date = text had no clear date; vague = only vague words. */
  status: 'ok' | 'none' | 'no_date' | 'vague';
  input: string | null;
};

/**
 * Resolve a date typed by the owner for a wait, using the shared NZ parser.
 * A clear date or clear past/future phrase resolves. Anything vague or
 * missing stays null: no date is invented.
 */
export function parseWaitDate(input: unknown, today: string): ParsedWaitDate {
  if (input == null) return { date: null, status: 'none', input: null };
  if (typeof input !== 'string') return { date: null, status: 'no_date', input: null };
  const text = input.trim();
  if (!text) return { date: null, status: 'none', input: '' };
  if (parseIsoParts(text)) return { date: text, status: 'ok', input: text };
  const mentions = findNzDateTimes(text, today);
  const dated = mentions.find((mention) => mention.date && mention.confidence !== 'low');
  if (dated?.date) return { date: dated.date, status: 'ok', input: text };
  const vague = mentions.some((mention) => mention.kind === 'vague' || mention.confidence === 'low');
  return { date: null, status: vague ? 'vague' : 'no_date', input: text };
}

function sincePhrase(sinceDate: string | null, today: string): string {
  if (!sinceDate) return 'with no date set';
  const days = calendarDaysBetween(sinceDate, today);
  if (days == null) return `since ${shortDateLabel(sinceDate)}`;
  if (days < 0) return `since ${shortDateLabel(sinceDate)}`;
  if (days === 0) return 'since today';
  if (days === 1) return 'since yesterday';
  if (days >= 14 && days % 7 === 0) return `since ${days / 7} weeks ago`;
  return `since ${days} days ago`;
}

function futureDatePhrase(dateIso: string, today: string): string {
  const days = calendarDaysBetween(today, dateIso);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return shortDateLabel(dateIso);
}

function defaultFollowUpKind(kind: WaitKind): FollowUpKind {
  if (kind === 'email') return 'email';
  if (kind === 'other') return 'task';
  return 'message';
}

function buildFollowUp(kind: FollowUpKind, title: string, waitingOn: string): FollowUpSuggestion {
  const who = waitingOn.trim() || 'them';
  const what = title.trim() || 'this';
  if (kind === 'email') {
    return {
      kind: 'email',
      label: 'Email draft',
      subject: `Following up: ${what}`,
      body: `Hi ${who},\n\nJust following up on ${what}. Is there an update?\n\nThanks`,
      ownerConfirms: true,
    };
  }
  if (kind === 'task') {
    return {
      kind: 'task',
      label: 'Task suggestion',
      taskText: `Follow up with ${who} on ${what}`,
      ownerConfirms: true,
    };
  }
  return {
    kind: 'message',
    label: 'Message draft',
    text: `Hi ${who}, just following up on ${what}. Is there an update?`,
    ownerConfirms: true,
  };
}

function buildItem(params: {
  id: string;
  recorded: boolean;
  kind: WaitKind;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  title: string;
  waitingOn: string;
  sinceDate: string | null;
  followUpOn: string | null;
  followUpKind: FollowUpKind | null;
  note: string | null;
  today: string;
}): WaitingItem {
  const { today } = params;
  const sinceLabel = sincePhrase(params.sinceDate, today);
  const title = params.title.trim() || 'Wait';
  const waitingOn = params.waitingOn.trim() || 'someone';
  let followUpStatus: WaitingItem['followUpStatus'] = 'no_date';
  let nextStep = 'No follow-up date set.';
  let followUp: FollowUpSuggestion | null = null;

  if (params.followUpOn) {
    const daysUntil = calendarDaysBetween(today, params.followUpOn);
    if (daysUntil != null && daysUntil > 0) {
      followUpStatus = 'scheduled';
      nextStep = `Follow-up set for ${futureDatePhrase(params.followUpOn, today)}.`;
    } else if (daysUntil != null) {
      followUpStatus = 'due';
      const suggestion = buildFollowUp(
        params.followUpKind ?? defaultFollowUpKind(params.kind),
        title,
        waitingOn,
      );
      followUp = suggestion;
      nextStep = suggestion.kind === 'email'
        ? 'Follow up: send an email.'
        : suggestion.kind === 'task'
          ? 'Follow up: add a task.'
          : 'Follow up: send a message.';
    }
  }

  return {
    id: params.id,
    recorded: params.recorded,
    kind: params.kind,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    title,
    waitingOn,
    sinceDate: params.sinceDate,
    sinceLabel,
    followUpOn: params.followUpOn,
    followUpStatus,
    nextStep,
    line: `${title} — waiting on ${waitingOn} ${sinceLabel}. ${nextStep}`,
    followUp,
    note: params.note,
  };
}

/**
 * Build the plain waiting list from recorded waits and real team rows.
 * Only open records are read. Real team rows are included only when the
 * owner pushed or offered the work and it is still open.
 */
export function buildWaitingOn(input: BuildWaitingOnInput): WaitingOnResult {
  const today = input.today;
  const items: WaitingItem[] = [];

  for (const record of input.records ?? []) {
    if (record.resolvedAt) continue;
    items.push(buildItem({
      id: record.id,
      recorded: true,
      kind: record.kind,
      sourceType: record.sourceType,
      sourceId: record.sourceId,
      title: record.title,
      waitingOn: record.waitingOn,
      sinceDate: record.sinceDate,
      followUpOn: record.followUpOn,
      followUpKind: record.followUpDefault,
      note: record.note,
      today,
    }));
  }

  for (const offer of input.offers ?? []) {
    const prefix = offer.offerState === 'pending' ? 'Task offer' : 'Pushed task';
    items.push(buildItem({
      id: `offer:${offer.id}`,
      recorded: false,
      kind: 'team_task',
      sourceType: 'offer',
      sourceId: offer.id,
      title: `${prefix}: ${offer.title}`,
      waitingOn: offer.waitingOn,
      sinceDate: offer.sinceDate,
      followUpOn: null,
      followUpKind: null,
      note: null,
      today,
    }));
  }

  for (const assignment of input.assignments ?? []) {
    const prefix = assignment.kind === 'job' ? 'Job handover' : 'Meeting handover';
    items.push(buildItem({
      id: `assignment:${assignment.id}`,
      recorded: false,
      kind: 'team_task',
      sourceType: 'assignment',
      sourceId: assignment.id,
      title: `${prefix}: ${assignment.title}`,
      waitingOn: assignment.waitingOn,
      sinceDate: assignment.sinceDate,
      followUpOn: null,
      followUpKind: null,
      note: null,
      today,
    }));
  }

  if (items.length === 0) {
    return {
      line: 'Nothing is waiting on anyone.',
      items: [],
      empty: true,
      today,
    };
  }

  return {
    line: items.length === 1 ? '1 wait is open.' : `${items.length} waits are open.`,
    items,
    empty: false,
    today,
  };
}
