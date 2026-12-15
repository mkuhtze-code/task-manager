import { describe, expect, it } from 'vitest';
import {
  listWorkReports,
  reportWork,
  type WorkReportRow,
  type WorkReportStore,
} from '@/lib/teams/workReports';
import type { TeamMemberRow, TeamRow } from '@/lib/teams/readModel';
import type { WorkAssignmentRow } from '@/lib/teams/workAssignments';

const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const MEMBER = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';
const ASSIGNMENT_ID = '66666666-6666-4666-8666-666666666666';
const COPY_JOB_ID = '77777777-7777-4777-8777-777777777777';
const COPY_MEETING_ID = '88888888-8888-4888-8888-888888888888';

function createFakeStore(overrides?: Partial<WorkAssignmentRow>): {
  store: WorkReportStore;
  rows: WorkReportRow[];
  doneJobs: Array<{ jobId: string; userId: string }>;
  doneMeetings: Array<{ meetingId: string; userId: string }>;
} {
  const rows: WorkReportRow[] = [];
  const doneJobs: Array<{ jobId: string; userId: string }> = [];
  const doneMeetings: Array<{ meetingId: string; userId: string }> = [];
  let seq = 0;

  const team: TeamRow = { id: TEAM_ID, name: 'Crew', owner_id: OWNER };
  const members: TeamMemberRow[] = [
    { team_id: TEAM_ID, user_id: OWNER, role: 'admin', status: 'active' },
    { team_id: TEAM_ID, user_id: ADMIN, role: 'admin', status: 'active' },
    { team_id: TEAM_ID, user_id: MEMBER, role: 'member', status: 'active' },
    { team_id: TEAM_ID, user_id: OTHER, role: 'member', status: 'active' },
  ];
  const assignments: WorkAssignmentRow[] = [
    {
      id: ASSIGNMENT_ID,
      team_id: TEAM_ID,
      created_by: OWNER,
      target_user_id: MEMBER,
      kind: 'job',
      source_id: '99999999-9999-4999-8999-999999999999',
      result_id: COPY_JOB_ID,
      title: 'Riverside roof',
      scheduled_date: '2026-12-20',
      starts_at: null,
      status: 'open',
      created_at: '2026-12-15T09:00:00.000Z',
      ...overrides,
    },
  ];
  const names: Record<string, string> = {
    [OWNER]: 'Owner',
    [ADMIN]: 'Admin',
    [MEMBER]: 'Sam Member',
    [OTHER]: 'Other Member',
  };

  const store: WorkReportStore = {
    async getAssignment(id) {
      return assignments.find((row) => row.id === id) ?? null;
    },
    async listAssignments(teamId) {
      return assignments.filter((row) => row.team_id === teamId);
    },
    async getTeam(id) {
      return id === team.id ? team : null;
    },
    async listTeamMembers(teamId) {
      return members.filter((row) => row.team_id === teamId);
    },
    async insertReport(input) {
      seq += 1;
      const row: WorkReportRow = {
        id: input.id ?? `report-${seq}`,
        team_id: input.team_id,
        assignment_id: input.assignment_id,
        reporter_id: input.reporter_id,
        status: input.status,
        note: input.note,
        photo_path: input.photo_path,
        created_at: `2026-12-15T10:0${seq}:00.000Z`,
      };
      rows.unshift(row);
      return row;
    },
    async listReports(teamId) {
      return rows.filter((row) => row.team_id === teamId);
    },
    async markJobCopyDone(input) {
      doneJobs.push(input);
    },
    async markMeetingCopyDone(input) {
      doneMeetings.push(input);
    },
    async getUserIdentities(userIds) {
      return userIds.map((userId) => ({
        userId,
        email: null,
        displayName: names[userId] ?? null,
      }));
    },
    async signPhoto(path) {
      return `https://storage.example/${path}`;
    },
  };
  return { store, rows, doneJobs, doneMeetings };
}

describe('team work reports', () => {
  it('lets the target report back with a status, note and photo', async () => {
    const { store, rows, doneJobs } = createFakeStore();
    const photo = `${MEMBER}/team-reports/${ASSIGNMENT_ID}/shot.jpg`;
    const result = await reportWork(store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'on_track',
      note: 'Scaffold is up.',
      photoPath: photo,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.statusLabel).toBe('On track');
    expect(result.value.reporterName).toBe('Sam Member');
    expect(result.value.assignmentTitle).toBe('Riverside roof');
    expect(result.value.photoUrl).toBe(`https://storage.example/${photo}`);
    expect(rows).toHaveLength(1);
    expect(doneJobs).toHaveLength(0);
  });

  it('marks the target copy done and never the sender original', async () => {
    const { store, doneJobs } = createFakeStore();
    const result = await reportWork(store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'done',
      note: 'Roof is finished.',
    });
    expect(result.ok).toBe(true);
    expect(doneJobs).toEqual([{ jobId: COPY_JOB_ID, userId: MEMBER }]);
  });

  it('marks a copied meeting completed when a meeting report is done', async () => {
    const { store, doneMeetings } = createFakeStore({
      kind: 'meeting',
      result_id: COPY_MEETING_ID,
      title: 'Site walk',
    });
    const result = await reportWork(store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'done',
    });
    expect(result.ok).toBe(true);
    expect(doneMeetings).toEqual([{ meetingId: COPY_MEETING_ID, userId: MEMBER }]);
  });

  it('stops another person from reporting on someone else work', async () => {
    const { store, rows } = createFakeStore();
    const result = await reportWork(store, {
      userId: OTHER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'done',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(403);
    expect(rows).toHaveLength(0);
  });

  it('validates status, note, photo path and open state', async () => {
    const { store } = createFakeStore();
    const badStatus = await reportWork(store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'finished',
    });
    expect(badStatus.ok).toBe(false);
    const badPhoto = await reportWork(store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'done',
      photoPath: `${OTHER}/team-reports/${ASSIGNMENT_ID}/x.jpg`,
    });
    expect(badPhoto.ok).toBe(false);
    const closed = createFakeStore({ status: 'cancelled' });
    const closedResult = await reportWork(closed.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'done',
    });
    expect(closedResult.ok).toBe(false);
    if (closedResult.ok) return;
    expect(closedResult.status).toBe(409);
  });

  it('lets managers read all reports and a member read only their own', async () => {
    const { store } = createFakeStore();
    await reportWork(store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: ASSIGNMENT_ID,
      status: 'on_track',
      note: 'Member note',
    });
    // Force a second report from another account to prove the read scope.
    await store.insertReport({
      team_id: TEAM_ID,
      assignment_id: ASSIGNMENT_ID,
      reporter_id: OTHER,
      status: 'blocked',
      note: 'Other note',
      photo_path: null,
    });

    const owner = await listWorkReports(store, { userId: OWNER, teamId: TEAM_ID });
    const admin = await listWorkReports(store, { userId: ADMIN, teamId: TEAM_ID });
    const member = await listWorkReports(store, { userId: MEMBER, teamId: TEAM_ID });
    expect(owner.ok && owner.value.reports).toHaveLength(2);
    expect(admin.ok && admin.value.reports).toHaveLength(2);
    expect(member.ok && member.value.reports).toHaveLength(1);
    expect(member.ok && member.value.reports[0].note).toBe('Member note');
  });
});
