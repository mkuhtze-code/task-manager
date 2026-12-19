/**
 * Server read for Waiting. It loads real stored waits and real team work that
 * the owner handed to someone else, then sends them through the shared
 * buildWaitingOn path. The same result feeds the screen, the API and MCP.
 */

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  buildWaitingOn,
  type FollowUpKind,
  type InferredAssignment,
  type InferredOffer,
  type WaitKind,
  type WaitingOnResult,
  type WaitingRecord,
  type WaitSourceType,
} from '@/lib/intelligence/waitingOn';

export function localDateInZone(value: Date | string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function asKind(value: unknown): WaitKind {
  return value === 'quote' || value === 'email' || value === 'team_task' || value === 'meeting_ask'
    ? value
    : 'other';
}

function asFollowUpKind(value: unknown): FollowUpKind | null {
  return value === 'task' || value === 'email' || value === 'message' ? value : null;
}

function asSourceType(value: unknown): WaitSourceType | null {
  return value === 'job' || value === 'task' || value === 'meeting' || value === 'offer'
    || value === 'assignment' || value === 'other' ? value : null;
}

function mapRecord(row: Record<string, any>): WaitingRecord {
  return {
    id: String(row.id),
    title: typeof row.title === 'string' ? row.title : 'Wait',
    kind: asKind(row.kind),
    waitingOn: typeof row.waiting_on === 'string' ? row.waiting_on : 'someone',
    sinceDate: typeof row.since_date === 'string' ? row.since_date.slice(0, 10) : null,
    followUpOn: typeof row.follow_up_on === 'string' ? row.follow_up_on.slice(0, 10) : null,
    followUpDefault: asFollowUpKind(row.follow_up_default),
    note: typeof row.note === 'string' ? row.note : null,
    sourceType: asSourceType(row.source_type),
    sourceId: typeof row.source_id === 'string' ? row.source_id : null,
    followUpTaskId: typeof row.follow_up_task_id === 'string' ? row.follow_up_task_id : null,
    resolvedAt: typeof row.resolved_at === 'string' ? row.resolved_at : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(0).toISOString(),
  };
}

async function readNames(userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  await Promise.all([...new Set(userIds)].map(async (userId) => {
    try {
      const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (error || !data.user) {
        names.set(userId, 'Team member');
        return;
      }
      const metadata = data.user.user_metadata as Record<string, unknown> | null;
      const rawName =
        typeof metadata?.full_name === 'string'
          ? metadata.full_name
          : typeof metadata?.name === 'string'
            ? metadata.name
            : null;
      names.set(userId, rawName?.trim() || data.user.email || 'Team member');
    } catch {
      names.set(userId, 'Team member');
    }
  }));
  return names;
}

export async function loadWaitingOn(
  userId: string,
  input: { today: string; timeZone: string },
): Promise<WaitingOnResult> {
  const { today, timeZone } = input;

  const [waitResult, offerResult, assignmentResult] = await Promise.all([
    supabaseAdmin
      .from('waiting_items')
      .select('id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,follow_up_task_id,resolved_at,created_at')
      .eq('user_id', userId)
      .is('resolved_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
    supabaseAdmin
      .from('task_offers')
      .select('id,title,status,target_user_id,resulting_task_id,created_at')
      .eq('created_by', userId)
      .in('status', ['pending', 'accepted'])
      .order('created_at', { ascending: false })
      .limit(100),
    supabaseAdmin
      .from('team_work_assignments')
      .select('id,kind,title,target_user_id,status,created_at')
      .eq('created_by', userId)
      .eq('status', 'open')
      .neq('target_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (waitResult.error) throw new Error('Could not read waits: ' + waitResult.error.message);
  const records = ((waitResult.data ?? []) as Record<string, any>[]).map(mapRecord);

  // Team rows are optional evidence. A workspace that has no team tables yet
  // still shows its recorded waits; a failed team read is not a fake wait.
  const offerRows = offerResult.error ? [] : (offerResult.data ?? []) as Record<string, any>[];
  const assignmentRows = assignmentResult.error ? [] : (assignmentResult.data ?? []) as Record<string, any>[];

  const acceptedTaskIds = offerRows
    .filter((row) => row.status === 'accepted' && typeof row.resulting_task_id === 'string')
    .map((row) => row.resulting_task_id as string);
  const taskStatuses = new Map<string, string>();
  if (acceptedTaskIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('tasks')
      .select('id,status')
      .in('id', acceptedTaskIds);
    for (const row of (data ?? []) as Array<{ id: string; status: string }>) {
      taskStatuses.set(row.id, row.status);
    }
  }

  const assignmentIds = assignmentRows.map((row) => String(row.id));
  const doneAssignments = new Set<string>();
  if (assignmentIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('team_work_reports')
      .select('assignment_id')
      .in('assignment_id', assignmentIds)
      .eq('status', 'done');
    for (const row of (data ?? []) as Array<{ assignment_id: string }>) {
      doneAssignments.add(row.assignment_id);
    }
  }

  const visibleOffers = offerRows.filter((row) => {
    if (typeof row.target_user_id !== 'string' || row.target_user_id === userId) return false;
    if (row.status === 'pending') return true;
    if (row.status === 'accepted') {
      if (typeof row.resulting_task_id !== 'string') return false;
      return taskStatuses.get(row.resulting_task_id) !== 'done';
    }
    return false;
  });

  const visibleAssignments = assignmentRows.filter((row) =>
    typeof row.target_user_id === 'string'
    && row.target_user_id !== userId
    && !doneAssignments.has(String(row.id)),
  );

  const targetIds = [
    ...visibleOffers.map((row) => String(row.target_user_id)),
    ...visibleAssignments.map((row) => String(row.target_user_id)),
  ];
  const names = await readNames(targetIds);

  const offers: InferredOffer[] = visibleOffers.map((row) => ({
    id: String(row.id),
    title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team task',
    waitingOn: names.get(String(row.target_user_id)) ?? 'Team member',
    sinceDate: localDateInZone(String(row.created_at), timeZone),
    offerState: row.status === 'pending' ? 'pending' : 'accepted',
  }));

  const assignments: InferredAssignment[] = visibleAssignments.map((row) => ({
    id: String(row.id),
    kind: row.kind === 'meeting' ? 'meeting' : 'job',
    title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team work',
    waitingOn: names.get(String(row.target_user_id)) ?? 'Team member',
    sinceDate: localDateInZone(String(row.created_at), timeZone),
  }));

  return buildWaitingOn({ today, records, offers, assignments });
}
