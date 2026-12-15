/**
 * Team work reports: the person doing given work reports back with a status,
 * a note and an optional photo. A manager reads every report in the team.
 *
 * The report is a new table. Existing team tables and their rules stay as they
 * are. A "done" report also marks the target's own copy done, never the
 * manager's original row.
 */

import {
  normalizeTeamRole,
  type TeamMemberRow,
  type TeamRole,
  type TeamRow,
} from './readModel';
import type { TeamServiceResult } from './service';
import type { TeamUserIdentity } from './store';
import type { WorkAssignmentRow } from './workAssignments';
import { isTeamId, isUserId } from './validation';

export type WorkReportStatus = 'on_track' | 'blocked' | 'done';

export interface WorkReportRow {
  id: string;
  team_id: string;
  assignment_id: string;
  reporter_id: string;
  status: string;
  note: string | null;
  photo_path: string | null;
  created_at: string;
}

export interface WorkReportView {
  id: string;
  teamId: string;
  assignmentId: string;
  assignmentTitle: string;
  assignmentKind: 'job' | 'meeting';
  targetUserId: string;
  reporterId: string;
  reporterName: string | null;
  status: WorkReportStatus;
  statusLabel: string;
  note: string | null;
  photoUrl: string | null;
  createdAt: string;
}

export interface WorkReportStore {
  getAssignment(assignmentId: string): Promise<WorkAssignmentRow | null>;
  listAssignments(teamId: string): Promise<WorkAssignmentRow[]>;
  getTeam(teamId: string): Promise<TeamRow | null>;
  listTeamMembers(teamId: string): Promise<TeamMemberRow[]>;
  insertReport(input: {
    id?: string;
    team_id: string;
    assignment_id: string;
    reporter_id: string;
    status: WorkReportStatus;
    note: string | null;
    photo_path: string | null;
  }): Promise<WorkReportRow>;
  listReports(teamId: string): Promise<WorkReportRow[]>;
  markJobCopyDone(input: { jobId: string; userId: string }): Promise<void>;
  markMeetingCopyDone(input: { meetingId: string; userId: string }): Promise<void>;
  getUserIdentities(userIds: string[]): Promise<TeamUserIdentity[]>;
  signPhoto?(path: string): Promise<string | null>;
}

const STATUS_LABEL: Record<WorkReportStatus, string> = {
  on_track: 'On track',
  blocked: 'Blocked',
  done: 'Done',
};

const NOTE_MAX = 2000;

function fail(status: number, error: string): TeamServiceResult<never> {
  return { ok: false, status, error };
}

function isReportStatus(value: unknown): value is WorkReportStatus {
  return value === 'on_track' || value === 'blocked' || value === 'done';
}

function validNote(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'string') return undefined;
  const note = value.trim();
  if (note.length === 0) return null;
  return note.length <= NOTE_MAX ? note : undefined;
}

function validPhotoPath(value: unknown, userId: string, assignmentId: string): string | null | undefined {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const path = value.trim();
  if (path.length === 0 || path.length > 500) return undefined;
  // The upload lands under the reporter's own storage prefix for this assignment.
  if (!path.startsWith(`${userId}/team-reports/${assignmentId}/`)) return undefined;
  return path;
}

/** The caller's standing on one team, or null when they cannot see it. */
async function readStanding(
  store: WorkReportStore,
  teamId: string,
  userId: string
): Promise<{ team: TeamRow; members: TeamMemberRow[]; canManage: boolean } | null> {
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

async function view(
  store: WorkReportStore,
  row: WorkReportRow,
  assignment: WorkAssignmentRow | undefined,
  nameOf: (userId: string) => string | null
): Promise<WorkReportView> {
  const status: WorkReportStatus = isReportStatus(row.status) ? row.status : 'on_track';
  let photoUrl: string | null = null;
  if (row.photo_path) {
    try {
      photoUrl = store.signPhoto ? await store.signPhoto(row.photo_path) : row.photo_path;
    } catch {
      photoUrl = null;
    }
  }
  return {
    id: row.id,
    teamId: row.team_id,
    assignmentId: row.assignment_id,
    assignmentTitle: assignment?.title ?? 'Team work',
    assignmentKind: assignment?.kind === 'meeting' ? 'meeting' : 'job',
    targetUserId: assignment?.target_user_id ?? row.reporter_id,
    reporterId: row.reporter_id,
    reporterName: nameOf(row.reporter_id),
    status,
    statusLabel: STATUS_LABEL[status],
    note: row.note,
    photoUrl,
    createdAt: row.created_at,
  };
}

/**
 * The target reports back on one assignment. Only the target may report. A
 * "done" report also marks the target's own copy done: job tasks become done,
 * a meeting copy becomes completed. The sender's original row is untouched.
 */
export async function reportWork(
  store: WorkReportStore,
  input: {
    userId: string;
    teamId: string;
    assignmentId: string;
    status: unknown;
    note?: unknown;
    photoPath?: unknown;
  }
): Promise<TeamServiceResult<WorkReportView>> {
  if (!isTeamId(input.teamId) || !isTeamId(input.assignmentId)) {
    return fail(400, 'A valid assignment id is required.');
  }
  if (!isUserId(input.userId)) {
    return fail(400, 'A valid user id is required.');
  }
  if (!isReportStatus(input.status)) {
    return fail(400, 'Choose On track, Blocked or Done.');
  }
  const note = validNote(input.note);
  if (note === undefined) {
    return fail(400, `The note must be ${NOTE_MAX} characters or fewer.`);
  }
  const photoPath = validPhotoPath(input.photoPath, input.userId, input.assignmentId);
  if (photoPath === undefined) {
    return fail(400, 'The photo path is not valid.');
  }

  const assignment = await store.getAssignment(input.assignmentId);
  if (!assignment || assignment.team_id !== input.teamId) {
    return fail(404, 'Assignment not found.');
  }
  if (assignment.target_user_id !== input.userId) {
    return fail(403, 'Only the person doing this work can report on it.');
  }
  if (assignment.status !== 'open') {
    return fail(409, 'This work is no longer open.');
  }

  const saved = await store.insertReport({
    team_id: input.teamId,
    assignment_id: assignment.id,
    reporter_id: input.userId,
    status: input.status,
    note,
    photo_path: photoPath,
  });

  if (input.status === 'done' && assignment.result_id) {
    if (assignment.kind === 'job') {
      await store.markJobCopyDone({
        jobId: assignment.result_id,
        userId: input.userId,
      });
    } else {
      await store.markMeetingCopyDone({
        meetingId: assignment.result_id,
        userId: input.userId,
      });
    }
  }

  const identity = (await store.getUserIdentities([input.userId]))[0];
  const name =
    identity?.displayName || identity?.email || null;
  return {
    ok: true,
    value: await view(store, saved, assignment, () => name),
  };
}

/**
 * Reports the caller can read for one team. Owner and admins read the whole
 * team; a plain member reads only their own reports.
 */
export async function listWorkReports(
  store: WorkReportStore,
  input: { userId: string; teamId: string }
): Promise<TeamServiceResult<{ reports: WorkReportView[] }>> {
  const standing = await readStanding(store, input.teamId, input.userId);
  if (!standing) return fail(404, 'Team not found.');

  const [rows, assignments] = await Promise.all([
    store.listReports(input.teamId),
    store.listAssignments(input.teamId),
  ]);
  const visible = standing.canManage
    ? rows
    : rows.filter((row) => row.reporter_id === input.userId);
  if (visible.length === 0) return { ok: true, value: { reports: [] } };

  const identityIds = [...new Set(visible.map((row) => row.reporter_id))];
  const identities = await store.getUserIdentities(identityIds);
  const byId = new Map(identities.map((row) => [row.userId, row]));
  const nameOf = (userId: string) => {
    const identity = byId.get(userId);
    return identity?.displayName || identity?.email || null;
  };
  const assignmentById = new Map(assignments.map((row) => [row.id, row]));

  const reports = await Promise.all(
    visible
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((row) => view(store, row, assignmentById.get(row.assignment_id), nameOf))
  );
  return { ok: true, value: { reports } };
}
