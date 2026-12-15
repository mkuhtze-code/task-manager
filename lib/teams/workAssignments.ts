/**
 * Team work assignments: a manager gives one job or one meeting to a
 * teammate.
 *
 * The job or meeting is copied into the teammate's own workspace, so it shows
 * on their Jobs or Meetings screen. The admin's original row stays private.
 * The assignment row is the record: the target reads it as "For you", the
 * sender reads it as "You gave".
 *
 * The service takes a narrow store, so tests use a small in-memory fake and no
 * network.
 */

import {
  normalizeTeamRole,
  type TeamMemberRow,
  type TeamRole,
  type TeamRow,
} from './readModel';
import type { TeamServiceResult } from './service';
import type { TeamUserIdentity } from './store';
import { isTeamId } from './validation';

export type WorkKind = 'job' | 'meeting';
export type WorkStatus = 'open' | 'cancelled';

export interface TeamJobRow {
  id: string;
  user_id: string;
  name: string;
  client: string | null;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  scheduled_date: string | null;
}

export interface TeamMeetingRow {
  id: string;
  user_id: string;
  text: string;
  kind: string | null;
  status: string | null;
  duration_mins: number;
  start_time: string | null;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
}

/** One open task on a job, read before it is copied. */
export interface TeamJobTaskRow {
  id: string;
  text: string;
  status: string;
  estimate_mins: number;
  order_index: number;
  info: string | null;
}

/** The store found an open assignment that already gives this item. */
export class DuplicateWorkAssignmentError extends Error {
  constructor() {
    super('You already gave this work to this person.');
    this.name = 'DuplicateWorkAssignmentError';
  }
}

export interface WorkAssignmentRow {
  id: string;
  team_id: string;
  created_by: string;
  target_user_id: string;
  kind: WorkKind;
  source_id: string;
  result_id: string | null;
  title: string;
  scheduled_date: string | null;
  starts_at: string | null;
  status: string;
  created_at: string;
}

export interface WorkProgress {
  total: number;
  done: number;
}

/** One assignment as the team screen shows it. */
export interface WorkAssignmentView {
  id: string;
  kind: WorkKind;
  title: string;
  status: WorkStatus;
  statusLabel: string;
  createdAt: string;
  createdById: string;
  createdByName: string | null;
  targetUserId: string;
  targetName: string | null;
  /** A job only: how many of the target's tasks on the copy are done. */
  progress: WorkProgress | null;
  /** A job only: the planned day, copied from the source job. */
  scheduledDate: string | null;
  /** A meeting only: the copied start time. */
  startsAt: string | null;
  /** The target's own copy of the work, when it was created. */
  resultId: string | null;
}

export interface AssignableWork {
  jobs: { id: string; name: string; detail: string | null }[];
  meetings: { id: string; text: string; detail: string | null }[];
}

export interface WorkStore {
  getTeam(teamId: string): Promise<TeamRow | null>;
  listTeamMembers(teamId: string): Promise<TeamMemberRow[]>;
  getJob(jobId: string): Promise<TeamJobRow | null>;
  getMeeting(meetingId: string): Promise<TeamMeetingRow | null>;
  insertAssignment(input: {
    team_id: string;
    created_by: string;
    target_user_id: string;
    kind: WorkKind;
    source_id: string;
    title: string;
    scheduled_date?: string | null;
    starts_at?: string | null;
  }): Promise<WorkAssignmentRow>;
  setAssignmentResult(input: {
    assignmentId: string;
    resultId: string;
  }): Promise<WorkAssignmentRow | null>;
  deleteAssignment(assignmentId: string): Promise<void>;
  getAssignment(assignmentId: string): Promise<WorkAssignmentRow | null>;
  findOpenAssignment(input: {
    teamId: string;
    kind: WorkKind;
    sourceId: string;
    targetUserId: string;
  }): Promise<WorkAssignmentRow | null>;
  cancelAssignment(input: {
    assignmentId: string;
    from: 'open';
  }): Promise<WorkAssignmentRow | null>;
  listAssignments(teamId: string): Promise<WorkAssignmentRow[]>;
  insertJobCopy(input: {
    userId: string;
    name: string;
    client: string | null;
    locationText: string | null;
    lat: number | null;
    lng: number | null;
    scheduledDate: string | null;
  }): Promise<{ id: string }>;
  listOpenJobTasks(jobId: string): Promise<TeamJobTaskRow[]>;
  insertJobTasks(input: {
    userId: string;
    jobId: string;
    tasks: {
      text: string;
      estimateMins: number;
      orderIndex: number;
      info: string | null;
    }[];
  }): Promise<{ count: number }>;
  deleteJobCopy(jobId: string): Promise<void>;
  insertMeetingCopy(input: {
    userId: string;
    text: string;
    kind: string;
    durationMins: number;
    startTime: string | null;
    locationText: string | null;
    lat: number | null;
    lng: number | null;
    notes: string | null;
  }): Promise<{ id: string }>;
  listOwnJobs(userId: string): Promise<TeamJobRow[]>;
  listOwnMeetings(userId: string): Promise<TeamMeetingRow[]>;
  countJobTasks(input: {
    jobId: string;
    userId: string;
  }): Promise<WorkProgress>;
  getUserIdentities(userIds: string[]): Promise<TeamUserIdentity[]>;
  recordActivity(input: {
    team_id: string;
    actor_id: string;
    target_user_id: string | null;
    action: 'work_assigned' | 'work_cancelled';
    role: TeamRole | null;
  }): Promise<void>;
}

export type WorkAssignedEmail = {
  to: string;
  teamName: string;
  title: string;
  kind: WorkKind;
  fromName: string;
  teamUrl: string;
};

export type WorkAssignedNotifier = (email: WorkAssignedEmail) => Promise<void>;

const KIND_NOUN: Record<WorkKind, string> = { job: 'job', meeting: 'meeting' };

const STATUS_LABEL: Record<WorkStatus, string> = {
  open: 'Open',
  cancelled: 'Cancelled',
};

function fail(status: number, error: string): TeamServiceResult<never> {
  return { ok: false, status, error };
}

function isWorkKind(value: unknown): value is WorkKind {
  return value === 'job' || value === 'meeting';
}

function isWorkStatus(value: string): value is WorkStatus {
  return value === 'open' || value === 'cancelled';
}

/** The caller's standing on one team, or null when they cannot see it. */
async function readStanding(
  store: WorkStore,
  teamId: string,
  userId: string
): Promise<{
  team: TeamRow;
  members: TeamMemberRow[];
  canManage: boolean;
} | null> {
  const team = await store.getTeam(teamId);
  if (!team) return null;
  const members = await store.listTeamMembers(teamId);
  const isOwner = team.owner_id === userId;
  const own = members.find(
    (member) => member.user_id === userId && member.status === 'active'
  );
  if (!isOwner && !own) return null;
  const role: TeamRole = isOwner ? 'admin' : normalizeTeamRole(own!.role);
  return { team, members, canManage: isOwner || role === 'admin' };
}

async function recordActivity(
  store: WorkStore,
  input: {
    teamId: string;
    actorId: string;
    targetId: string | null;
    action: 'work_assigned' | 'work_cancelled';
    role: TeamRole | null;
  }
): Promise<void> {
  try {
    await store.recordActivity({
      team_id: input.teamId,
      actor_id: input.actorId,
      target_user_id: input.targetId,
      action: input.action,
      role: input.role,
    });
  } catch (error) {
    console.error('[teams] work activity write failed', error);
  }
}

/** The target must be an active member, or the owner who always holds a seat. */
function findTarget(
  team: TeamRow,
  members: TeamMemberRow[],
  targetUserId: string
): TeamMemberRow | null {
  if (targetUserId === team.owner_id) {
    return {
      team_id: team.id,
      user_id: team.owner_id,
      role: 'admin',
      status: 'active',
    };
  }
  return (
    members.find(
      (member) =>
        member.user_id === targetUserId && member.status === 'active'
    ) ?? null
  );
}

/**
 * Give one job to one teammate. Only the owner or an admin may do this, and
 * only with a job they own. The job is copied into the teammate's workspace;
 * the admin's own job does not change.
 */
export async function assignJob(
  store: WorkStore,
  input: {
    actorId: string;
    teamId: string;
    targetUserId: unknown;
    itemId: unknown;
  },
  notify?: WorkAssignedNotifier
): Promise<TeamServiceResult<WorkAssignmentView>> {
  if (
    typeof input.targetUserId !== 'string' ||
    input.targetUserId.length === 0
  ) {
    return fail(400, 'Choose a teammate to receive this job.');
  }
  if (typeof input.itemId !== 'string' || input.itemId.length === 0) {
    return fail(400, 'Choose a job to give.');
  }
  if (input.targetUserId === input.actorId) {
    return fail(409, 'You cannot give work to yourself.');
  }
  if (!isTeamId(input.itemId)) {
    return fail(400, 'A valid job id is required.');
  }

  const standing = await readStanding(store, input.teamId, input.actorId);
  if (!standing) return fail(404, 'Team not found.');
  if (!standing.canManage) {
    return fail(403, 'Only the owner or an admin can give work.');
  }
  const target = findTarget(
    standing.team,
    standing.members,
    input.targetUserId
  );
  if (!target) return fail(404, 'This person is not an active member.');

  const job = await store.getJob(input.itemId);
  if (!job || job.user_id !== input.actorId) {
    return fail(404, 'This job belongs to another workspace.');
  }

  const alreadyGiven = await store.findOpenAssignment({
    teamId: input.teamId,
    kind: 'job',
    sourceId: job.id,
    targetUserId: input.targetUserId,
  });
  if (alreadyGiven) {
    return fail(409, 'You already gave this job to this person.');
  }

  // A job with no work on it is not usable. Copy its open tasks with it.
  const openTasks = await store.listOpenJobTasks(job.id);

  let assignment: WorkAssignmentRow;
  try {
    assignment = await store.insertAssignment({
      team_id: input.teamId,
      created_by: input.actorId,
      target_user_id: input.targetUserId,
      kind: 'job',
      source_id: job.id,
      title: job.name,
      scheduled_date: job.scheduled_date,
    });
  } catch (error) {
    if (error instanceof DuplicateWorkAssignmentError) {
      return fail(409, 'You already gave this job to this person.');
    }
    throw error;
  }

  let copyId: string | null = null;
  try {
    const copy = await store.insertJobCopy({
      userId: input.targetUserId,
      name: job.name,
      client: job.client,
      locationText: job.location_text,
      lat: job.lat,
      lng: job.lng,
      scheduledDate: job.scheduled_date,
    });
    copyId = copy.id;
    if (openTasks.length > 0) {
      await store.insertJobTasks({
        userId: input.targetUserId,
        jobId: copy.id,
        tasks: openTasks.map((task) => ({
          text: task.text,
          estimateMins: task.estimate_mins,
          orderIndex: task.order_index,
          info: task.info,
        })),
      });
    }
  } catch (error) {
    // Leave nothing behind: no half job with no tasks, and no open record.
    if (copyId) {
      try {
        await store.deleteJobCopy(copyId);
      } catch (cleanupError) {
        console.error('[teams] job copy cleanup failed', cleanupError);
      }
    }
    await store.deleteAssignment(assignment.id);
    throw error;
  }

  const saved =
    (await store.setAssignmentResult({
      assignmentId: assignment.id,
      resultId: copyId!,
    })) ?? assignment;

  await afterAssign(
    store,
    {
      team: standing.team,
      actorId: input.actorId,
      targetId: input.targetUserId,
      role: normalizeTeamRole(target.role),
      title: job.name,
      kind: 'job',
      assignment: saved,
    },
    notify
  );
  return { ok: true, value: view(saved, {}) };
}

/**
 * Give one meeting to one teammate. Only the owner or an admin may do this,
 * and only with a meeting they own. The meeting is copied into the teammate's
 * workspace as a scheduled commitment.
 */
export async function assignMeeting(
  store: WorkStore,
  input: {
    actorId: string;
    teamId: string;
    targetUserId: unknown;
    itemId: unknown;
  },
  notify?: WorkAssignedNotifier
): Promise<TeamServiceResult<WorkAssignmentView>> {
  if (
    typeof input.targetUserId !== 'string' ||
    input.targetUserId.length === 0
  ) {
    return fail(400, 'Choose a teammate to receive this meeting.');
  }
  if (typeof input.itemId !== 'string' || input.itemId.length === 0) {
    return fail(400, 'Choose a meeting to give.');
  }
  if (input.targetUserId === input.actorId) {
    return fail(409, 'You cannot give work to yourself.');
  }
  if (!isTeamId(input.itemId)) {
    return fail(400, 'A valid meeting id is required.');
  }

  const standing = await readStanding(store, input.teamId, input.actorId);
  if (!standing) return fail(404, 'Team not found.');
  if (!standing.canManage) {
    return fail(403, 'Only the owner or an admin can give work.');
  }
  const target = findTarget(
    standing.team,
    standing.members,
    input.targetUserId
  );
  if (!target) return fail(404, 'This person is not an active member.');

  const meeting = await store.getMeeting(input.itemId);
  if (!meeting || meeting.user_id !== input.actorId) {
    return fail(404, 'This meeting belongs to another workspace.');
  }

  const alreadyGiven = await store.findOpenAssignment({
    teamId: input.teamId,
    kind: 'meeting',
    sourceId: meeting.id,
    targetUserId: input.targetUserId,
  });
  if (alreadyGiven) {
    return fail(409, 'You already gave this meeting to this person.');
  }

  let assignment: WorkAssignmentRow;
  try {
    assignment = await store.insertAssignment({
      team_id: input.teamId,
      created_by: input.actorId,
      target_user_id: input.targetUserId,
      kind: 'meeting',
      source_id: meeting.id,
      title: meeting.text,
      starts_at: meeting.start_time,
    });
  } catch (error) {
    if (error instanceof DuplicateWorkAssignmentError) {
      return fail(409, 'You already gave this meeting to this person.');
    }
    throw error;
  }

  let copy: { id: string };
  try {
    copy = await store.insertMeetingCopy({
      userId: input.targetUserId,
      text: meeting.text,
      kind: meeting.kind ?? 'meeting',
      durationMins: meeting.duration_mins,
      startTime: meeting.start_time,
      locationText: meeting.location_text,
      lat: meeting.lat,
      lng: meeting.lng,
      notes: meeting.notes,
    });
  } catch (error) {
    await store.deleteAssignment(assignment.id);
    throw error;
  }

  const saved =
    (await store.setAssignmentResult({
      assignmentId: assignment.id,
      resultId: copy.id,
    })) ?? assignment;

  await afterAssign(
    store,
    {
      team: standing.team,
      actorId: input.actorId,
      targetId: input.targetUserId,
      role: normalizeTeamRole(target.role),
      title: meeting.text,
      kind: 'meeting',
      assignment: saved,
    },
    notify
  );
  return { ok: true, value: view(saved, {}) };
}

/**
 * Record the action and send one email after the copy is saved. A failed log
 * write or email never removes the work.
 */
async function afterAssign(
  store: WorkStore,
  input: {
    team: TeamRow;
    actorId: string;
    targetId: string;
    role: TeamRole;
    title: string;
    kind: WorkKind;
    assignment: WorkAssignmentRow;
  },
  notify?: WorkAssignedNotifier
): Promise<void> {
  await recordActivity(store, {
    teamId: input.team.id,
    actorId: input.actorId,
    targetId: input.targetId,
    action: 'work_assigned',
    role: input.role,
  });

  if (!notify) return;
  try {
    const identities = await store.getUserIdentities([
      input.actorId,
      input.targetId,
    ]);
    const targetIdentity = identities.find(
      (row) => row.userId === input.targetId
    );
    const actorIdentity = identities.find(
      (row) => row.userId === input.actorId
    );
    if (!targetIdentity?.email) return;
    await notify({
      to: targetIdentity.email,
      teamName: input.team.name,
      title: input.title,
      kind: input.kind,
      fromName:
        actorIdentity?.displayName ||
        actorIdentity?.email ||
        'A teammate',
      teamUrl: `/teams/${input.team.id}`,
    });
  } catch (error) {
    console.error('[teams] work email failed', error);
  }
}

/** The sender or a manager withdraws an open assignment. */
export async function cancelWorkAssignment(
  store: WorkStore,
  input: { actorId: string; teamId: string; assignmentId: string }
): Promise<TeamServiceResult<WorkAssignmentView>> {
  const assignment = await store.getAssignment(input.assignmentId);
  if (!assignment || assignment.team_id !== input.teamId) {
    return fail(404, 'Assignment not found.');
  }

  const standing = await readStanding(store, input.teamId, input.actorId);
  if (!standing) return fail(404, 'Team not found.');
  if (assignment.created_by !== input.actorId && !standing.canManage) {
    return fail(403, 'Only the sender or a manager can cancel this work.');
  }

  const cancelled = await store.cancelAssignment({
    assignmentId: assignment.id,
    from: 'open',
  });
  if (!cancelled) return fail(409, 'This work is no longer open.');

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.actorId,
    targetId: assignment.target_user_id,
    action: 'work_cancelled',
    role: null,
  });

  return { ok: true, value: view(cancelled, {}) };
}

/**
 * The work to show on the team screen: what the caller was given, what the
 * caller gave, and — for a manager — the caller's own jobs and meetings they
 * can give.
 */
export async function listTeamWork(
  store: WorkStore,
  input: { userId: string; teamId: string }
): Promise<
  TeamServiceResult<{
    incoming: WorkAssignmentView[];
    sent: WorkAssignmentView[];
    assignable: AssignableWork;
  }>
> {
  const standing = await readStanding(store, input.teamId, input.userId);
  if (!standing) return fail(404, 'Team not found.');

  const rows = (await store.listAssignments(input.teamId)).filter(
    (row) =>
      row.target_user_id === input.userId || row.created_by === input.userId
  );

  const [identities, ownJobs, ownMeetings] = await Promise.all([
    rows.length
      ? store.getUserIdentities([
          ...new Set(rows.flatMap((row) => [row.created_by, row.target_user_id])),
        ])
      : Promise.resolve([]),
    standing.canManage ? store.listOwnJobs(input.userId) : Promise.resolve([]),
    standing.canManage
      ? store.listOwnMeetings(input.userId)
      : Promise.resolve([]),
  ]);

  const identityById = new Map(identities.map((row) => [row.userId, row]));
  const nameOf = (userId: string) => {
    const identity = identityById.get(userId);
    return identity?.displayName || identity?.email || null;
  };

  const views = await Promise.all(
    rows.map(async (row) => {
      const progress =
        row.kind === 'job' && row.result_id
          ? await store.countJobTasks({
              jobId: row.result_id,
              userId: row.target_user_id,
            })
          : null;
      return view(row, {
        createdByName: nameOf(row.created_by),
        targetName: nameOf(row.target_user_id),
        progress,
      });
    })
  );

  const order = (a: WorkAssignmentView, b: WorkAssignmentView) =>
    Number(b.status === 'open') - Number(a.status === 'open') ||
    b.createdAt.localeCompare(a.createdAt);

  return {
    ok: true,
    value: {
      incoming: views
        .filter((row) => row.targetUserId === input.userId)
        .sort(order),
      sent: views.filter((row) => row.createdById === input.userId).sort(order),
      assignable: {
        jobs: ownJobs.map((job) => ({
          id: job.id,
          name: job.name,
          detail: job.client || job.scheduled_date || null,
        })),
        meetings: ownMeetings.map((meeting) => ({
          id: meeting.id,
          text: meeting.text,
          detail: meeting.start_time
            ? meeting.start_time.slice(0, 16).replace('T', ' ')
            : null,
        })),
      },
    },
  };
}

function view(
  row: WorkAssignmentRow,
  names: {
    createdByName?: string | null;
    targetName?: string | null;
    progress?: WorkProgress | null;
  }
): WorkAssignmentView {
  const status = isWorkStatus(row.status) ? row.status : 'open';
  const progress = names.progress ?? null;
  const done =
    row.kind === 'job' &&
    progress !== null &&
    progress.total > 0 &&
    progress.done === progress.total;
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    status,
    statusLabel: status === 'cancelled' ? STATUS_LABEL.cancelled : done ? 'Done' : STATUS_LABEL.open,
    createdAt: row.created_at,
    createdById: row.created_by,
    createdByName: names.createdByName ?? null,
    targetUserId: row.target_user_id,
    targetName: names.targetName ?? null,
    progress,
    scheduledDate: row.scheduled_date,
    startsAt: row.starts_at,
    resultId: row.result_id ?? null,
  };
}

/**
 * The dashboard read: managers see every assignment in their team, while a
 * plain member sees only their own. The existing listTeamWork shape stays the
 * same for the old screens and tests.
 */
export async function listTeamWorkBoard(
  store: WorkStore,
  input: { userId: string; teamId: string }
): Promise<
  TeamServiceResult<{
    incoming: WorkAssignmentView[];
    sent: WorkAssignmentView[];
    all: WorkAssignmentView[];
    assignable: AssignableWork;
  }>
> {
  const standing = await readStanding(store, input.teamId, input.userId);
  if (!standing) return fail(404, 'Team not found.');

  const rows = (await store.listAssignments(input.teamId)).filter((row) =>
    standing.canManage
      ? true
      : row.target_user_id === input.userId || row.created_by === input.userId
  );

  const [identities, ownJobs, ownMeetings] = await Promise.all([
    rows.length
      ? store.getUserIdentities([
          ...new Set(rows.flatMap((row) => [row.created_by, row.target_user_id])),
        ])
      : Promise.resolve([]),
    standing.canManage ? store.listOwnJobs(input.userId) : Promise.resolve([]),
    standing.canManage
      ? store.listOwnMeetings(input.userId)
      : Promise.resolve([]),
  ]);

  const identityById = new Map(identities.map((row) => [row.userId, row]));
  const nameOf = (userId: string) => {
    const identity = identityById.get(userId);
    return identity?.displayName || identity?.email || null;
  };

  const views = await Promise.all(
    rows.map(async (row) => {
      const progress =
        row.kind === 'job' && row.result_id
          ? await store.countJobTasks({
              jobId: row.result_id,
              userId: row.target_user_id,
            })
          : null;
      return view(row, {
        createdByName: nameOf(row.created_by),
        targetName: nameOf(row.target_user_id),
        progress,
      });
    })
  );

  const order = (a: WorkAssignmentView, b: WorkAssignmentView) =>
    Number(b.status === 'open') - Number(a.status === 'open') ||
    b.createdAt.localeCompare(a.createdAt);

  return {
    ok: true,
    value: {
      incoming: views
        .filter((row) => row.targetUserId === input.userId)
        .sort(order),
      sent: views.filter((row) => row.createdById === input.userId).sort(order),
      all: views.sort(order),
      assignable: {
        jobs: ownJobs.map((job) => ({
          id: job.id,
          name: job.name,
          detail: job.client || job.scheduled_date || null,
        })),
        meetings: ownMeetings.map((meeting) => ({
          id: meeting.id,
          text: meeting.text,
          detail: meeting.start_time
            ? meeting.start_time.slice(0, 16).replace('T', ' ')
            : null,
        })),
      },
    },
  };
}

export function workKindNoun(kind: WorkKind): string {
  return KIND_NOUN[kind];
}
