import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assignJob,
  assignMeeting,
  cancelWorkAssignment,
  listTeamWork,
  type TeamJobRow,
  type TeamMeetingRow,
  type WorkAssignmentRow,
  type WorkStore,
} from '@/lib/teams/workAssignments';

const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const MEMBER = '44444444-4444-4444-8444-444444444444';
const OUTSIDER = '55555555-5555-4555-8555-555555555555';
const JOB_ID = '66666666-6666-4666-8666-666666666666';
const OTHER_JOB_ID = '77777777-7777-4777-8777-777777777777';
const MEETING_ID = '88888888-8888-4888-8888-888888888888';
const DONE_TASK_ID = '99999999-9999-4999-8999-999999999999';
const OPEN_TASK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createFakeStore() {
  const assignments: WorkAssignmentRow[] = [];
  const jobs: TeamJobRow[] = [
    {
      id: JOB_ID,
      user_id: OWNER,
      name: 'Riverside roof',
      client: 'Harbour Co',
      location_text: '12 Mill Lane',
      lat: 51.5,
      lng: -0.1,
      scheduled_date: '2026-12-20',
    },
    {
      id: OTHER_JOB_ID,
      user_id: MEMBER,
      name: 'Private job',
      client: null,
      location_text: null,
      lat: null,
      lng: null,
      scheduled_date: null,
    },
  ];
  const meetings: TeamMeetingRow[] = [
    {
      id: MEETING_ID,
      user_id: OWNER,
      text: 'Site walk',
      kind: 'inspection',
      status: 'scheduled',
      duration_mins: 45,
      start_time: '2026-12-21T09:30:00.000Z',
      location_text: 'Gate 4',
      lat: null,
      lng: null,
      notes: 'Bring keys',
    },
  ];
  const copies: Array<Record<string, unknown>> = [];
  const activity: Array<Record<string, unknown>> = [];
  const taskCounts = new Map<string, { total: number; done: number }>();
  const jobTasks = [
    {
      id: OPEN_TASK_ID,
      text: 'Order tiles',
      status: 'pending',
      estimate_mins: 20,
      order_index: 1,
      info: 'Grey slate',
    },
    {
      id: DONE_TASK_ID,
      text: 'Measure roof',
      status: 'done',
      estimate_mins: 15,
      order_index: 0,
      info: null,
    },
  ];
  const copiedTasks: Array<Record<string, unknown>> = [];
  const deletedJobs: string[] = [];
  let seq = 0;
  let failCopy = false;
  let failTaskCopy = false;

  const team = { id: TEAM_ID, name: 'Crew', owner_id: OWNER };
  const members = [
    { team_id: TEAM_ID, user_id: ADMIN, role: 'admin', status: 'active' },
    { team_id: TEAM_ID, user_id: MEMBER, role: 'member', status: 'active' },
    {
      team_id: TEAM_ID,
      user_id: OUTSIDER,
      role: 'member',
      status: 'invited',
    },
  ];

  const store: WorkStore = {
    async getTeam(teamId) {
      return teamId === TEAM_ID ? team : null;
    },
    async listTeamMembers(teamId) {
      return teamId === TEAM_ID ? members : [];
    },
    async getJob(jobId) {
      return jobs.find((row) => row.id === jobId) ?? null;
    },
    async getMeeting(meetingId) {
      return meetings.find((row) => row.id === meetingId) ?? null;
    },
    async insertAssignment(input) {
      seq += 1;
      const row: WorkAssignmentRow = {
        id: `assignment-${seq}`,
        team_id: input.team_id,
        created_by: input.created_by,
        target_user_id: input.target_user_id,
        kind: input.kind,
        source_id: input.source_id,
        result_id: null,
        title: input.title,
        scheduled_date: input.scheduled_date ?? null,
        starts_at: input.starts_at ?? null,
        status: 'open',
        created_at: new Date(2026, 11, 13, 9, seq).toISOString(),
      };
      assignments.push(row);
      return row;
    },
    async setAssignmentResult(input) {
      const row = assignments.find((item) => item.id === input.assignmentId);
      if (!row) return null;
      row.result_id = input.resultId;
      return { ...row };
    },
    async deleteAssignment(assignmentId) {
      const index = assignments.findIndex((item) => item.id === assignmentId);
      if (index >= 0) assignments.splice(index, 1);
    },
    async getAssignment(assignmentId) {
      return assignments.find((row) => row.id === assignmentId) ?? null;
    },
    async findOpenAssignment(input) {
      return (
        assignments.find(
          (row) =>
            row.team_id === input.teamId &&
            row.kind === input.kind &&
            row.source_id === input.sourceId &&
            row.target_user_id === input.targetUserId &&
            row.status === 'open'
        ) ?? null
      );
    },
    async cancelAssignment(input) {
      const row = assignments.find((item) => item.id === input.assignmentId);
      if (!row || row.status !== input.from) return null;
      row.status = 'cancelled';
      return { ...row };
    },
    async listAssignments(teamId) {
      return assignments.filter((row) => row.team_id === teamId);
    },
    async insertJobCopy(input) {
      if (failCopy) throw new Error('copy failed');
      seq += 1;
      const id = `job-copy-${seq}`;
      copies.push({ kind: 'job', id, ...input });
      return { id };
    },
    async listOpenJobTasks(jobId) {
      if (jobId !== JOB_ID) return [];
      return jobTasks.filter(
        (task) => task.status === 'pending' || task.status === 'active'
      );
    },
    async insertJobTasks(input) {
      if (failTaskCopy) throw new Error('task copy failed');
      for (const task of input.tasks) {
        copiedTasks.push({ userId: input.userId, jobId: input.jobId, ...task });
      }
      return { count: input.tasks.length };
    },
    async deleteJobCopy(jobId) {
      deletedJobs.push(jobId);
    },
    async insertMeetingCopy(input) {
      if (failCopy) throw new Error('copy failed');
      seq += 1;
      const id = `meeting-copy-${seq}`;
      copies.push({ kind: 'meeting', id, ...input });
      return { id };
    },
    async listOwnJobs(userId) {
      return jobs.filter((row) => row.user_id === userId);
    },
    async listOwnMeetings(userId) {
      return meetings.filter((row) => row.user_id === userId);
    },
    async countJobTasks(input) {
      return taskCounts.get(input.jobId) ?? { total: 0, done: 0 };
    },
    async getUserIdentities(userIds) {
      return userIds.map((userId) => ({
        userId,
        email: `${userId.slice(0, 4)}@test.local`,
        displayName: userId === OWNER ? 'Owner Name' : null,
      }));
    },
    async recordActivity(input) {
      activity.push(input);
    },
  };

  return {
    store,
    assignments,
    jobs,
    meetings,
    copies,
    activity,
    taskCounts,
    copiedTasks,
    deletedJobs,
    jobTasks,
    setFailCopy(value: boolean) {
      failCopy = value;
    },
    setFailTaskCopy(value: boolean) {
      failTaskCopy = value;
    },
  };
}

let fake: ReturnType<typeof createFakeStore>;

beforeEach(() => {
  fake = createFakeStore();
});

describe('assignJob', () => {
  it('copies an owned job to the teammate and records the assignment', async () => {
    const notify = vi.fn().mockResolvedValue(undefined);
    const result = await assignJob(
      fake.store,
      {
        actorId: OWNER,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        itemId: JOB_ID,
      },
      notify
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      kind: 'job',
      title: 'Riverside roof',
      status: 'open',
      scheduledDate: '2026-12-20',
      targetUserId: MEMBER,
    });
    expect(fake.assignments).toHaveLength(1);
    expect(fake.assignments[0]).toMatchObject({
      created_by: OWNER,
      target_user_id: MEMBER,
      source_id: JOB_ID,
      result_id: 'job-copy-2',
      status: 'open',
    });
    expect(fake.copies[0]).toMatchObject({
      kind: 'job',
      userId: MEMBER,
      name: 'Riverside roof',
      client: 'Harbour Co',
      locationText: '12 Mill Lane',
      scheduledDate: '2026-12-20',
    });
    expect(fake.activity).toEqual([
      expect.objectContaining({
        action: 'work_assigned',
        actor_id: OWNER,
        target_user_id: MEMBER,
      }),
    ]);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0][0]).toMatchObject({
      to: '4444@test.local',
      kind: 'job',
      title: 'Riverside roof',
      teamName: 'Crew',
      fromName: 'Owner Name',
    });
  });

  it('copies the open tasks onto the teammate job', async () => {
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });

    expect(result.ok).toBe(true);
    expect(fake.copiedTasks).toEqual([
      {
        userId: MEMBER,
        jobId: 'job-copy-2',
        text: 'Order tiles',
        estimateMins: 20,
        orderIndex: 1,
        info: 'Grey slate',
      },
    ]);
    expect(fake.copiedTasks.map((task) => task.text)).not.toContain(
      'Measure roof'
    );
  });

  it('refuses the same job for the same person twice', async () => {
    const first = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    expect(first.ok).toBe(true);

    const second = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    expect(second).toMatchObject({
      ok: false,
      status: 409,
      error: 'You already gave this job to this person.',
    });
    expect(fake.assignments).toHaveLength(1);
    expect(fake.copies).toHaveLength(1);
    expect(fake.copiedTasks).toHaveLength(1);
  });

  it('gives the same job to a second person', async () => {
    await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    const second = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: ADMIN,
      itemId: JOB_ID,
    });
    expect(second.ok).toBe(true);
    expect(fake.assignments).toHaveLength(2);
  });

  it('gives the job again after a cancel', async () => {
    const first = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    if (!first.ok) throw new Error(first.error);
    await cancelWorkAssignment(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      assignmentId: first.value.id,
    });

    const again = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    expect(again.ok).toBe(true);
  });

  it('removes the job copy when a task copy fails', async () => {
    fake.setFailTaskCopy(true);
    await expect(
      assignJob(fake.store, {
        actorId: OWNER,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        itemId: JOB_ID,
      })
    ).rejects.toThrow('task copy failed');
    expect(fake.assignments).toHaveLength(0);
    expect(fake.deletedJobs).toEqual(['job-copy-2']);
  });

  it('keeps the work when the email fails', async () => {
    const notify = vi.fn().mockRejectedValue(new Error('smtp down'));
    const result = await assignJob(
      fake.store,
      {
        actorId: OWNER,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        itemId: JOB_ID,
      },
      notify
    );
    expect(result.ok).toBe(true);
    expect(fake.assignments).toHaveLength(1);
    expect(fake.copies).toHaveLength(1);
  });

  it('keeps the copy when the activity write fails', async () => {
    fake.store.recordActivity = async () => {
      throw new Error('log down');
    };
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    expect(result.ok).toBe(true);
    expect(fake.assignments).toHaveLength(1);
    expect(fake.copies).toHaveLength(1);
  });

  it('removes the assignment when the copy fails', async () => {
    fake.setFailCopy(true);
    await expect(
      assignJob(fake.store, {
        actorId: OWNER,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        itemId: JOB_ID,
      })
    ).rejects.toThrow('copy failed');
    expect(fake.assignments).toHaveLength(0);
  });

  it('refuses a job that belongs to another person', async () => {
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: OTHER_JOB_ID,
    });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('refuses a plain member', async () => {
    const result = await assignJob(fake.store, {
      actorId: MEMBER,
      teamId: TEAM_ID,
      targetUserId: ADMIN,
      itemId: OTHER_JOB_ID,
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
  });

  it('refuses a target who has not joined', async () => {
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: OUTSIDER,
      itemId: JOB_ID,
    });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('refuses work for the caller', async () => {
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: OWNER,
      itemId: JOB_ID,
    });
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it('refuses a malformed job id', async () => {
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: 'not-a-uuid',
    });
    expect(result).toMatchObject({ ok: false, status: 400 });
  });
});

describe('assignMeeting', () => {
  it('copies an owned meeting as a scheduled commitment', async () => {
    const result = await assignMeeting(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: MEETING_ID,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      kind: 'meeting',
      title: 'Site walk',
      startsAt: '2026-12-21T09:30:00.000Z',
    });
    expect(fake.copies[0]).toMatchObject({
      kind: 'inspection',
      userId: MEMBER,
      text: 'Site walk',
      durationMins: 45,
      startTime: '2026-12-21T09:30:00.000Z',
      locationText: 'Gate 4',
      notes: 'Bring keys',
    });
  });
});

describe('assignMeeting duplicates', () => {
  it('refuses the same meeting for the same person twice', async () => {
    const input = {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: MEETING_ID,
    };
    expect((await assignMeeting(fake.store, input)).ok).toBe(true);
    const second = await assignMeeting(fake.store, input);
    expect(second).toMatchObject({
      ok: false,
      status: 409,
      error: 'You already gave this meeting to this person.',
    });
    expect(fake.assignments).toHaveLength(1);
    expect(fake.copies).toHaveLength(1);
  });
});

describe('cancelWorkAssignment', () => {
  async function give() {
    const result = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    if (!result.ok) throw new Error(result.error);
    return result.value;
  }

  it('lets the sender cancel and records the action', async () => {
    const given = await give();
    const result = await cancelWorkAssignment(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      assignmentId: given.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe('cancelled');
    expect(fake.activity.at(-1)).toMatchObject({
      action: 'work_cancelled',
      team_id: TEAM_ID,
      target_user_id: MEMBER,
    });
  });

  it('refuses a second cancel', async () => {
    const given = await give();
    await cancelWorkAssignment(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      assignmentId: given.id,
    });
    const result = await cancelWorkAssignment(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      assignmentId: given.id,
    });
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it('refuses a member who is not the sender', async () => {
    const given = await give();
    const result = await cancelWorkAssignment(fake.store, {
      actorId: MEMBER,
      teamId: TEAM_ID,
      assignmentId: given.id,
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
  });
});

describe('listTeamWork', () => {
  it('shows what a member was given and nothing to give', async () => {
    await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });

    const result = await listTeamWork(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.incoming).toHaveLength(1);
    expect(result.value.sent).toHaveLength(0);
    expect(result.value.assignable).toEqual({ jobs: [], meetings: [] });
  });

  it('shows the sender their work and the items they can give', async () => {
    await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });

    const result = await listTeamWork(fake.store, {
      userId: OWNER,
      teamId: TEAM_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.sent).toHaveLength(1);
    expect(result.value.incoming).toHaveLength(0);
    expect(result.value.assignable.jobs.map((job) => job.id)).toEqual([JOB_ID]);
    expect(result.value.assignable.meetings.map((meeting) => meeting.id)).toEqual([
      MEETING_ID,
    ]);
  });

  it('marks a job done when all its tasks are done', async () => {
    const given = await assignJob(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      itemId: JOB_ID,
    });
    if (!given.ok) throw new Error(given.error);
    fake.taskCounts.set('job-copy-2', { total: 3, done: 3 });

    const result = await listTeamWork(fake.store, {
      userId: OWNER,
      teamId: TEAM_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.sent[0]).toMatchObject({
      statusLabel: 'Done',
      progress: { total: 3, done: 3 },
    });
  });
});
