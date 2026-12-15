import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptTaskOffer,
  acknowledgePushedTask,
  cancelTaskOffer,
  declineTaskOffer,
  listTaskOffers,
  listTeamOffersBoard,
  offerTask,
  type TaskOfferRow,
  type TaskOfferStore,
} from '@/lib/teams/taskOffers';

const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const MEMBER = '44444444-4444-4444-8444-444444444444';
const OUTSIDER = '55555555-5555-4555-8555-555555555555';

type FakeTask = {
  id: string;
  userId: string;
  text: string;
  info: string | null;
  estimateMins: number;
  createdVia: string;
  status: string;
  offerId: string | null;
  acknowledgedAt: string | null;
};

function createFakeStore() {
  const offers: TaskOfferRow[] = [];
  const tasks: FakeTask[] = [];
  const activity: Array<Record<string, unknown>> = [];
  let seq = 0;

  const team = { id: TEAM_ID, name: 'Crew', owner_id: OWNER };
  const members = [
    { team_id: TEAM_ID, user_id: ADMIN, role: 'admin', status: 'active' },
    { team_id: TEAM_ID, user_id: MEMBER, role: 'member', status: 'active' },
  ];

  function seedTask(userId: string, text = 'Fix the gate'): FakeTask {
    seq += 1;
    const task: FakeTask = {
      id: `task-${seq}`,
      userId,
      text,
      info: 'Side entrance',
      estimateMins: 30,
      createdVia: 'manual',
      status: 'pending',
      offerId: null,
      acknowledgedAt: null,
    };
    tasks.push(task);
    return task;
  }

  const store: TaskOfferStore = {
    async getTeam(teamId) {
      return teamId === TEAM_ID ? team : null;
    },
    async listTeamMembers(teamId) {
      return teamId === TEAM_ID ? members : [];
    },
    async getOffer(offerId) {
      return offers.find((row) => row.id === offerId) ?? null;
    },
    async listOffers(teamId) {
      return offers.filter((row) => row.team_id === teamId);
    },
    async insertOffer(input) {
      seq += 1;
      const row: TaskOfferRow = {
        id: `offer-${seq}`,
        team_id: input.team_id,
        created_by: input.created_by,
        target_user_id: input.target_user_id,
        title: input.title,
        notes: input.notes,
        suggested_mins: input.suggested_mins,
        status: 'pending',
        resulting_task_id: input.resulting_task_id ?? null,
        source_task_id: input.source_task_id ?? null,
        created_at: new Date(2026, 11, 1, 9, seq).toISOString(),
        resolved_at: null,
      };
      offers.push(row);
      return { ...row };
    },
    async updateOffer(input) {
      const row = offers.find((offer) => offer.id === input.offerId);
      if (!row || row.status !== input.from) return null;
      row.status = input.to;
      if (input.resultingTaskId !== undefined) {
        row.resulting_task_id = input.resultingTaskId;
      }
      if (input.resolved !== undefined) {
        row.resolved_at = input.resolved
          ? new Date(2026, 11, 2).toISOString()
          : null;
      }
      return { ...row };
    },
    async getTask(taskId) {
      const task = tasks.find((row) => row.id === taskId);
      if (!task) return null;
      return {
        id: task.id,
        user_id: task.userId,
        status: task.status,
        team_offer_id: task.offerId,
        team_offer_acknowledged_at: task.acknowledgedAt,
      };
    },
    async createTask(input) {
      seq += 1;
      const task: FakeTask = {
        id: `task-${seq}`,
        userId: input.userId,
        text: input.text,
        info: input.info,
        estimateMins: input.estimateMins,
        createdVia: input.createdVia,
        status: 'pending',
        offerId: input.offerId,
        acknowledgedAt: input.acknowledgedAt ?? null,
      };
      tasks.push(task);
      return { id: task.id };
    },
    async moveTask(input) {
      const task = tasks.find(
        (row) => row.id === input.taskId && row.userId === input.fromUserId
      );
      if (!task) return null;
      task.userId = input.toUserId;
      task.offerId = input.offerId;
      task.acknowledgedAt = null;
      task.status = 'pending';
      return { id: task.id };
    },
    async acknowledgeTask(input) {
      const task = tasks.find(
        (row) => row.id === input.taskId && row.userId === input.userId
      );
      if (!task) return null;
      task.acknowledgedAt = input.acknowledgedAt;
      return { id: task.id };
    },
    async restoreTask(input) {
      const task = tasks.find(
        (row) => row.id === input.taskId && row.userId === input.userId
      );
      if (!task) return;
      task.userId = input.ownerId;
      task.offerId = null;
      task.acknowledgedAt = null;
      task.status = 'pending';
    },
    async deleteTask(taskId) {
      const index = tasks.findIndex((row) => row.id === taskId);
      if (index >= 0) tasks.splice(index, 1);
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

  return { store, offers, tasks, activity, seedTask };
}

let fake: ReturnType<typeof createFakeStore>;

beforeEach(() => {
  fake = createFakeStore();
});

async function offer(actorId: string, targetUserId = MEMBER) {
  return offerTask(fake.store, {
    actorId,
    teamId: TEAM_ID,
    targetUserId,
    title: 'Fix the gate',
    notes: 'Side entrance',
    suggestedMins: 30,
  });
}

describe('offerTask', () => {
  it('lets an admin offer a task and emails the target once', async () => {
    const notify = vi.fn().mockResolvedValue(undefined);
    const result = await offerTask(
      fake.store,
      {
        actorId: ADMIN,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        title: '  Fix the gate  ',
        notes: 'Side entrance',
        suggestedMins: 30,
      },
      notify
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.title).toBe('Fix the gate');
    expect(result.value.status).toBe('pending');
    expect(result.value.statusLabel).toBe('Waiting');
    expect(result.value.targetUserId).toBe(MEMBER);
    expect(result.value.taskId).toBe(fake.tasks[0].id);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      to: '4444@test.local',
      teamName: 'Crew',
      title: 'Fix the gate',
      todayUrl: `/?task=${fake.tasks[0].id}`,
    });
    expect(fake.tasks[0]).toMatchObject({
      userId: MEMBER,
      offerId: fake.offers[0].id,
      acknowledgedAt: null,
    });
    expect(fake.activity.map((row) => row.action)).toEqual(['task_offered']);
  });

  it('moves the owner task to the receiver at once and takes it off the owner plate', async () => {
    const source = fake.seedTask(ADMIN, 'Order tiles');
    const notify = vi.fn().mockResolvedValue(undefined);
    const result = await offerTask(
      fake.store,
      {
        actorId: ADMIN,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        title: source.text,
        notes: source.info,
        suggestedMins: source.estimateMins,
        taskId: source.id,
      },
      notify
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.taskId).toBe(source.id);
    expect(result.value.statusLabel).toBe('Waiting');
    expect(fake.tasks).toHaveLength(1);
    expect(fake.tasks[0]).toMatchObject({
      id: source.id,
      userId: MEMBER,
      text: 'Order tiles',
      info: 'Side entrance',
      offerId: fake.offers[0].id,
      acknowledgedAt: null,
      status: 'pending',
    });
    expect(fake.tasks.filter((task) => task.userId === ADMIN)).toHaveLength(0);
    expect(fake.offers[0]).toMatchObject({
      source_task_id: source.id,
      resulting_task_id: source.id,
      status: 'pending',
    });
    expect(notify.mock.calls[0][0].todayUrl).toBe(`/?task=${source.id}`);
  });

  it('refuses a task that is not the sender\'s or was already sent', async () => {
    const source = fake.seedTask(ADMIN, 'Order tiles');
    const notMine = await offerTask(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    expect(notMine).toMatchObject({ ok: false, status: 403 });

    const sent = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    expect(sent.ok).toBe(true);
    const again = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    expect(again).toMatchObject({ ok: false });
    expect(fake.tasks.filter((task) => task.userId === ADMIN)).toHaveLength(0);
  });

  it('lets the owner offer without a membership row', async () => {
    const result = await offer(OWNER);
    expect(result.ok).toBe(true);
  });

  it('lets an admin offer a task to the owner', async () => {
    const result = await offer(ADMIN, OWNER);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.targetUserId).toBe(OWNER);
    expect(fake.activity[0]).toMatchObject({
      action: 'task_offered',
      target_user_id: OWNER,
      role: 'admin',
    });
  });

  it('refuses a plain member', async () => {
    const result = await offer(MEMBER, ADMIN);
    expect(result).toMatchObject({
      ok: false,
      status: 403,
    });
  });

  it('refuses a person who is not on the team', async () => {
    const result = await offerTask(fake.store, {
      actorId: OUTSIDER,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('refuses a target who is not an active member', async () => {
    const result = await offer(ADMIN, OUTSIDER);
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('refuses an offer to yourself', async () => {
    const result = await offer(ADMIN, ADMIN);
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it('checks the title and the estimate', async () => {
    const empty = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: '   ',
    });
    expect(empty).toMatchObject({ ok: false, status: 400 });

    const badMins = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
      suggestedMins: -5,
    });
    expect(badMins).toMatchObject({ ok: false, status: 400 });
  });

  it('keeps the offer when the email fails', async () => {
    const notify = vi.fn().mockRejectedValue(new Error('mail down'));
    const result = await offer(
      ADMIN,
      // keeps the default target
    );
    expect(result.ok).toBe(true);

    const failing = await offerTask(
      fake.store,
      {
        actorId: ADMIN,
        teamId: TEAM_ID,
        targetUserId: MEMBER,
        title: 'Second task',
      },
      notify
    );
    expect(failing.ok).toBe(true);
    expect(fake.offers).toHaveLength(2);
  });
});

describe('acceptTaskOffer and acknowledgePushedTask', () => {
  it('accepts in Today and moves the same offer from Waiting to Accepted', async () => {
    const source = fake.seedTask(ADMIN, 'Order tiles');
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    if (!made.ok) throw new Error('offer failed');

    const before = await listTeamOffersBoard(fake.store, {
      userId: OWNER,
      teamId: TEAM_ID,
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.value.all[0]).toMatchObject({
      id: made.value.id,
      status: 'pending',
      statusLabel: 'Waiting',
      taskId: source.id,
    });

    const accepted = await acknowledgePushedTask(fake.store, {
      userId: MEMBER,
      taskId: source.id,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.value.taskId).toBe(source.id);
    expect(accepted.value.acknowledgedAt).toBeTruthy();
    expect(accepted.value.offer).toMatchObject({
      id: made.value.id,
      status: 'accepted',
      statusLabel: 'Accepted',
    });
    expect(fake.tasks[0].acknowledgedAt).toBe(accepted.value.acknowledgedAt);
    expect(fake.offers).toHaveLength(1);
    expect(fake.offers[0]).toMatchObject({
      id: made.value.id,
      status: 'accepted',
      resulting_task_id: source.id,
    });

    const after = await listTeamOffersBoard(fake.store, {
      userId: OWNER,
      teamId: TEAM_ID,
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.all).toHaveLength(1);
    expect(after.value.all[0]).toMatchObject({
      id: made.value.id,
      status: 'accepted',
      statusLabel: 'Accepted',
    });

    const repeat = await acknowledgePushedTask(fake.store, {
      userId: MEMBER,
      taskId: source.id,
    });
    expect(repeat.ok).toBe(true);
    if (!repeat.ok) return;
    expect(repeat.value.acknowledgedAt).toBe(accepted.value.acknowledgedAt);
    expect(
      fake.activity.filter((row) => row.action === 'task_offer_accepted')
    ).toHaveLength(1);
  });

  it('refuses another person acknowledging and an unlinked task', async () => {
    const source = fake.seedTask(ADMIN, 'Order tiles');
    await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    const wrong = await acknowledgePushedTask(fake.store, {
      userId: ADMIN,
      taskId: source.id,
    });
    expect(wrong).toMatchObject({ ok: false, status: 403 });

    const plain = fake.seedTask(MEMBER, 'Own task');
    const unlinked = await acknowledgePushedTask(fake.store, {
      userId: MEMBER,
      taskId: plain.id,
    });
    expect(unlinked).toMatchObject({ ok: false, status: 400 });
  });

  it('keeps the Teams accept action working for the linked task', async () => {
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
      notes: 'Side entrance',
      suggestedMins: 30,
    });
    if (!made.ok) throw new Error('offer failed');

    const result = await acceptTaskOffer(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(fake.tasks).toHaveLength(1);
    expect(fake.tasks[0]).toMatchObject({
      userId: MEMBER,
      text: 'Fix the gate',
      info: 'Side entrance',
      estimateMins: 30,
      createdVia: 'team_offer',
      offerId: made.value.id,
    });
    expect(fake.tasks[0].acknowledgedAt).toBeTruthy();
    expect(result.value.taskId).toBe(fake.tasks[0].id);
    expect(fake.offers[0]).toMatchObject({
      status: 'accepted',
      resulting_task_id: fake.tasks[0].id,
    });
    expect(fake.activity.map((row) => row.action)).toContain(
      'task_offer_accepted'
    );
  });

  it('uses 15 minutes when the offer has no estimate', async () => {
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    if (!made.ok) throw new Error('offer failed');

    await acceptTaskOffer(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(fake.tasks[0].estimateMins).toBe(15);
  });

  it('refuses another person and a second accept', async () => {
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    if (!made.ok) throw new Error('offer failed');

    const wrong = await acceptTaskOffer(fake.store, {
      userId: ADMIN,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(wrong).toMatchObject({ ok: false, status: 403 });

    const first = await acceptTaskOffer(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(first.ok).toBe(true);

    const second = await acceptTaskOffer(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(second).toMatchObject({ ok: false, status: 409 });
    expect(fake.tasks).toHaveLength(1);
  });

  it('puts the offer back to pending when the task write fails', async () => {
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    if (!made.ok) throw new Error('offer failed');
    fake.tasks.splice(0, 1);

    fake.store.createTask = async () => {
      throw new Error('insert failed');
    };

    await expect(
      acceptTaskOffer(fake.store, {
        userId: MEMBER,
        teamId: TEAM_ID,
        offerId: made.value.id,
      })
    ).rejects.toThrow('insert failed');
    expect(fake.offers[0].status).toBe('pending');
  });
});

describe('decline and cancel', () => {
  it('lets the target decline and removes a newly created task', async () => {
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    if (!made.ok) throw new Error('offer failed');
    expect(fake.tasks).toHaveLength(1);

    const result = await declineTaskOffer(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(result.ok).toBe(true);
    expect(fake.offers[0].status).toBe('declined');
    expect(fake.tasks).toHaveLength(0);
  });

  it('returns a moved source task to the owner when the target declines', async () => {
    const source = fake.seedTask(ADMIN, 'Order tiles');
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    if (!made.ok) throw new Error('offer failed');

    const result = await declineTaskOffer(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(result.ok).toBe(true);
    expect(fake.offers[0].status).toBe('declined');
    expect(fake.tasks).toHaveLength(1);
    expect(fake.tasks[0]).toMatchObject({
      id: source.id,
      userId: ADMIN,
      offerId: null,
      acknowledgedAt: null,
    });
  });

  it('returns a moved source task to the owner when a manager cancels', async () => {
    const source = fake.seedTask(ADMIN, 'Order tiles');
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: source.text,
      taskId: source.id,
    });
    if (!made.ok) throw new Error('offer failed');

    const cancelled = await cancelTaskOffer(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(cancelled.ok).toBe(true);
    expect(fake.offers[0].status).toBe('cancelled');
    expect(fake.tasks[0]).toMatchObject({ userId: ADMIN, offerId: null });
  });

  it('refuses a decline from the sender', async () => {
    const made = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    if (!made.ok) throw new Error('offer failed');

    const result = await declineTaskOffer(fake.store, {
      userId: ADMIN,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
  });

  it('lets a manager cancel and refuses a plain member', async () => {
    const made = await offer(ADMIN);
    if (!made.ok) throw new Error('offer failed');

    const denied = await cancelTaskOffer(fake.store, {
      actorId: MEMBER,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(denied).toMatchObject({ ok: false, status: 403 });

    const cancelled = await cancelTaskOffer(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      offerId: made.value.id,
    });
    expect(cancelled.ok).toBe(true);
    expect(fake.offers[0].status).toBe('cancelled');
  });
});

describe('listTaskOffers', () => {
  it('splits the offers sent and received by the caller', async () => {
    const toMember = await offerTask(fake.store, {
      actorId: ADMIN,
      teamId: TEAM_ID,
      targetUserId: MEMBER,
      title: 'Fix the gate',
    });
    const toAdmin = await offerTask(fake.store, {
      actorId: OWNER,
      teamId: TEAM_ID,
      targetUserId: ADMIN,
      title: 'Quote the job',
    });
    expect(toMember.ok && toAdmin.ok).toBe(true);

    const forMember = await listTaskOffers(fake.store, {
      userId: MEMBER,
      teamId: TEAM_ID,
    });
    expect(forMember.ok).toBe(true);
    if (!forMember.ok) return;
    expect(forMember.value.incoming.map((row) => row.title)).toEqual([
      'Fix the gate',
    ]);
    expect(forMember.value.sent).toEqual([]);
    expect(forMember.value.incoming[0].createdByName).toBe('3333@test.local');
    expect(forMember.value.incoming[0].statusLabel).toBe('Waiting');

    const forAdmin = await listTaskOffers(fake.store, {
      userId: ADMIN,
      teamId: TEAM_ID,
    });
    if (!forAdmin.ok) throw new Error('list failed');
    expect(forAdmin.value.incoming.map((row) => row.title)).toEqual([
      'Quote the job',
    ]);
    expect(forAdmin.value.sent.map((row) => row.title)).toEqual([
      'Fix the gate',
    ]);
    expect(forAdmin.value.incoming[0].createdByName).toBe('Owner Name');
  });

  it('keeps an outsider out', async () => {
    const result = await listTaskOffers(fake.store, {
      userId: OUTSIDER,
      teamId: TEAM_ID,
    });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });
});
