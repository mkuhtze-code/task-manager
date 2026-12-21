/**
 * Task offers: one person gives a task to one teammate.
 *
 * A pushed task is live for the receiver at once: the owner's task row moves
 * to the receiver with a link to the offer and no acknowledgement timestamp.
 * It lands in the receiver's Today as new and waiting. Accepting it in Today
 * stamps the task and moves the same offer row from pending to accepted, so
 * Teams and Today always show one state.
 *
 * If the receiver declines or a manager cancels before acceptance, a moved
 * source task goes back to the owner and a task created from scratch is
 * removed. Resolved offers stay in the table as history.
 *
 * The service takes a narrow store, so tests use a small in-memory fake and no
 * network.
 */

import { normalizeTeamRole, type TeamRole } from './readModel';
import type { TeamServiceResult } from './service';
import type { TeamMemberRow, TeamRow } from './readModel';
import type { TeamUserIdentity } from './store';

export type TaskOfferStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface TaskOfferRow {
  id: string;
  team_id: string;
  created_by: string;
  target_user_id: string;
  title: string;
  notes: string | null;
  suggested_mins: number | null;
  status: string;
  resulting_task_id: string | null;
  source_task_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface TaskOwnershipRow {
  id: string;
  user_id: string;
  status: string;
  team_offer_id: string | null;
  team_offer_acknowledged_at: string | null;
}

/** One offer as the team screen shows it, with the names to display. */
export interface TaskOfferView {
  id: string;
  title: string;
  notes: string | null;
  suggestedMins: number | null;
  status: TaskOfferStatus;
  createdAt: string;
  createdById: string;
  createdByName: string | null;
  targetUserId: string;
  targetName: string | null;
  statusLabel: string;
  taskId: string | null;
}

export interface TaskOfferStore {
  getTeam(teamId: string): Promise<TeamRow | null>;
  listTeamMembers(teamId: string): Promise<TeamMemberRow[]>;
  getOffer(offerId: string): Promise<TaskOfferRow | null>;
  listOffers(teamId: string): Promise<TaskOfferRow[]>;
  insertOffer(input: {
    team_id: string;
    created_by: string;
    target_user_id: string;
    title: string;
    notes: string | null;
    suggested_mins: number | null;
    source_task_id?: string | null;
    resulting_task_id?: string | null;
  }): Promise<TaskOfferRow>;
  /**
   * Change one offer only when it still has `from` as its status. Returns null
   * when another request changed it first, so the caller can say so.
   */
  updateOffer(input: {
    offerId: string;
    from: TaskOfferStatus;
    to: TaskOfferStatus;
    resultingTaskId?: string | null;
    resolved?: boolean;
  }): Promise<TaskOfferRow | null>;
  getTask(taskId: string): Promise<TaskOwnershipRow | null>;
  createTask(input: {
    userId: string;
    text: string;
    info: string | null;
    estimateMins: number;
    createdVia: string;
    offerId: string;
    acknowledgedAt?: string | null;
  }): Promise<{ id: string }>;
  moveTask(input: {
    taskId: string;
    fromUserId: string;
    toUserId: string;
    offerId: string;
  }): Promise<{ id: string } | null>;
  acknowledgeTask(input: {
    taskId: string;
    userId: string;
    acknowledgedAt: string;
  }): Promise<{ id: string } | null>;
  restoreTask(input: {
    taskId: string;
    userId: string;
    ownerId: string;
  }): Promise<void>;
  deleteTask(taskId: string): Promise<void>;
  getUserIdentities(userIds: string[]): Promise<TeamUserIdentity[]>;
  recordActivity(input: {
    team_id: string;
    actor_id: string;
    target_user_id: string | null;
    action:
      | 'task_offered'
      | 'task_offer_accepted'
      | 'task_offer_declined'
      | 'task_offer_cancelled';
    role: TeamRole | null;
  }): Promise<void>;
}

export type TaskOfferEmail = {
  to: string;
  teamName: string;
  title: string;
  fromName: string;
  todayUrl: string;
};

export type TaskOfferNotifier = (offer: TaskOfferEmail) => Promise<void>;

const TITLE_MAX = 140;
const NOTES_MAX = 2000;
const DEFAULT_ESTIMATE_MINS = 15;
const MAX_ESTIMATE_MINS = 1440;

const STATUS_LABEL: Record<TaskOfferStatus, string> = {
  pending: 'Waiting',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

function fail(status: number, error: string): TeamServiceResult<never> {
  return { ok: false, status, error };
}

function isOfferStatus(value: string): value is TaskOfferStatus {
  return (
    value === 'pending' ||
    value === 'accepted' ||
    value === 'declined' ||
    value === 'cancelled'
  );
}

function validTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const title = value.trim();
  return title.length > 0 && title.length <= TITLE_MAX ? title : null;
}

function validNotes(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'string') return undefined;
  const notes = value.trim();
  if (notes.length === 0) return null;
  return notes.length <= NOTES_MAX ? notes : undefined;
}

function validMins(value: unknown): number | null | undefined {
  if (value == null || value === '') return null;
  const mins = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(mins) || mins < 0 || mins > MAX_ESTIMATE_MINS) {
    return undefined;
  }
  return mins;
}

const TEAM_ACTIVITY_ACTION = {
  offered: 'task_offered',
  accepted: 'task_offer_accepted',
  declined: 'task_offer_declined',
  cancelled: 'task_offer_cancelled',
} as const;

/** The caller's standing on one team, or null when they cannot see it. */
async function readStanding(
  store: TaskOfferStore,
  teamId: string,
  userId: string
): Promise<{
  team: TeamRow;
  members: TeamMemberRow[];
  role: TeamRole;
  isOwner: boolean;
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
  const role = isOwner ? 'admin' : normalizeTeamRole(own!.role);
  return { team, members, role, isOwner, canManage: isOwner || role === 'admin' };
}

async function recordActivity(
  store: TaskOfferStore,
  input: {
    teamId: string;
    actorId: string;
    targetId: string | null;
    action:
      | 'task_offered'
      | 'task_offer_accepted'
      | 'task_offer_declined'
      | 'task_offer_cancelled';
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
    console.error('[teams] offer activity write failed', error);
  }
}

/** Undo a live pushed task when the offer closes before acceptance. */
async function withdrawPushedTask(
  store: TaskOfferStore,
  offer: TaskOfferRow
): Promise<void> {
  const taskId = offer.resulting_task_id;
  if (!taskId) return;
  const task = await store.getTask(taskId);
  if (!task) return;
  if (offer.source_task_id && task.id === offer.source_task_id) {
    await store.restoreTask({
      taskId: task.id,
      userId: offer.target_user_id,
      ownerId: offer.created_by,
    });
    return;
  }
  await store.deleteTask(task.id);
}

/**
 * Offer one task to one active member. Only the owner or an admin may offer,
 * and nobody may offer a task to themselves.
 *
 * With a source task id, the owner's task row moves to the receiver at once.
 * Without one, a fresh receiver task is created at once. Either way the task
 * lands in Today as new and waiting, and Teams tracks the same offer row.
 */
export async function offerTask(
  store: TaskOfferStore,
  input: {
    actorId: string;
    teamId: string;
    targetUserId: unknown;
    title: unknown;
    notes?: unknown;
    suggestedMins?: unknown;
    taskId?: unknown;
  },
  notify?: TaskOfferNotifier
): Promise<TeamServiceResult<TaskOfferView>> {
  const title = validTitle(input.title);
  if (!title) {
    return fail(400, `A title between 1 and ${TITLE_MAX} characters is required.`);
  }
  const notes = validNotes(input.notes);
  if (notes === undefined) {
    return fail(400, `Notes must be ${NOTES_MAX} characters or fewer.`);
  }
  const mins = validMins(input.suggestedMins);
  if (mins === undefined) {
    return fail(400, `The estimate must be a whole number of minutes, 0 to ${MAX_ESTIMATE_MINS}.`);
  }
  if (typeof input.targetUserId !== 'string' || input.targetUserId.length === 0) {
    return fail(400, 'Choose a teammate to receive this task.');
  }
  if (input.targetUserId === input.actorId) {
    return fail(409, 'You cannot offer a task to yourself.');
  }
  if (
    input.taskId !== undefined &&
    input.taskId !== null &&
    (typeof input.taskId !== 'string' || input.taskId.trim().length === 0)
  ) {
    return fail(400, 'A valid task id is required.');
  }

  const standing = await readStanding(store, input.teamId, input.actorId);
  if (!standing) return fail(404, 'Team not found.');
  if (!standing.canManage) {
    return fail(403, 'Only the owner or an admin can offer a task.');
  }

  // The owner always holds a seat, with or without an active member row.
  const targetIsOwner = input.targetUserId === standing.team.owner_id;
  const target = targetIsOwner
    ? { user_id: standing.team.owner_id, role: 'admin' }
    : standing.members.find(
        (member) =>
          member.user_id === input.targetUserId && member.status === 'active'
      );
  if (!target) return fail(404, 'This person is not an active member.');

  let sourceTask: TaskOwnershipRow | null = null;
  if (typeof input.taskId === 'string') {
    sourceTask = await store.getTask(input.taskId.trim());
    if (!sourceTask) return fail(404, 'Task not found.');
    if (sourceTask.user_id !== input.actorId) {
      return fail(403, 'You can only send your own task.');
    }
    if (sourceTask.status === 'done') {
      return fail(409, 'A completed task cannot be sent.');
    }
    if (sourceTask.team_offer_id) {
      return fail(409, 'This task has already been sent to a teammate.');
    }
  }

  let offer = await store.insertOffer({
    team_id: input.teamId,
    created_by: input.actorId,
    target_user_id: input.targetUserId,
    title,
    notes,
    suggested_mins: mins,
    source_task_id: sourceTask?.id ?? null,
    resulting_task_id: sourceTask?.id ?? null,
  });

  let taskId = sourceTask?.id ?? '';
  try {
    if (sourceTask) {
      const moved = await store.moveTask({
        taskId: sourceTask.id,
        fromUserId: input.actorId,
        toUserId: input.targetUserId,
        offerId: offer.id,
      });
      if (!moved) throw new Error('The task could not be moved to the receiver.');
    } else {
      const created = await store.createTask({
        userId: input.targetUserId,
        text: title,
        info: notes,
        estimateMins: mins ?? DEFAULT_ESTIMATE_MINS,
        createdVia: 'team_offer',
        offerId: offer.id,
        acknowledgedAt: null,
      });
      taskId = created.id;
      const linked = await store.updateOffer({
        offerId: offer.id,
        from: 'pending',
        to: 'pending',
        resultingTaskId: taskId,
      });
      if (!linked) throw new Error('The task could not be linked to the offer.');
      offer = linked;
    }
  } catch (error) {
    await store
      .updateOffer({
        offerId: offer.id,
        from: 'pending',
        to: 'cancelled',
        resolved: true,
      })
      .catch(() => undefined);
    throw error;
  }

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.actorId,
    targetId: input.targetUserId,
    action: TEAM_ACTIVITY_ACTION.offered,
    role: normalizeTeamRole(target.role),
  });

  const [identities] = await Promise.all([
    store.getUserIdentities([input.targetUserId, input.actorId]),
  ]);
  const targetIdentity = identities.find(
    (row) => row.userId === input.targetUserId
  );
  const actorIdentity = identities.find((row) => row.userId === input.actorId);

  // The offer and task are saved first. A failed email never removes them.
  if (notify && targetIdentity?.email) {
    try {
      await notify({
        to: targetIdentity.email,
        teamName: standing.team.name,
        title,
        fromName:
          actorIdentity?.displayName || actorIdentity?.email || 'A teammate',
        todayUrl: `/?task=${encodeURIComponent(taskId)}`,
      });
    } catch (error) {
      console.error('[teams] offer email failed', error);
    }
  }

  return {
    ok: true,
    value: view(offer, {
      createdByName: actorIdentity?.displayName || actorIdentity?.email || null,
      targetName: targetIdentity?.displayName || targetIdentity?.email || null,
    }),
  };
}

/**
 * Claim a pending offer as accepted. The claim happens first, so two taps
 * cannot race. If the task write fails, the offer goes back to pending.
 */
async function markOfferAccepted(
  store: TaskOfferStore,
  offer: TaskOfferRow,
  userId: string
): Promise<TeamServiceResult<{ taskId: string; offer: TaskOfferView }>> {
  const claimed = await store.updateOffer({
    offerId: offer.id,
    from: 'pending',
    to: 'accepted',
  });
  if (!claimed) return fail(409, 'This offer is no longer open.');

  const now = new Date().toISOString();
  let taskId = offer.resulting_task_id;

  try {
    if (taskId) {
      const task = await store.getTask(taskId);
      if (!task) {
        const created = await store.createTask({
          userId,
          text: offer.title,
          info: offer.notes,
          estimateMins: offer.suggested_mins ?? DEFAULT_ESTIMATE_MINS,
          createdVia: 'team_offer',
          offerId: offer.id,
          acknowledgedAt: now,
        });
        taskId = created.id;
      } else if (task.user_id === userId) {
        await store.acknowledgeTask({ taskId, userId, acknowledgedAt: now });
      } else {
        throw new Error('This task is no longer with the receiver.');
      }
    } else {
      const created = await store.createTask({
        userId,
        text: offer.title,
        info: offer.notes,
        estimateMins: offer.suggested_mins ?? DEFAULT_ESTIMATE_MINS,
        createdVia: 'team_offer',
        offerId: offer.id,
        acknowledgedAt: now,
      });
      taskId = created.id;
    }
  } catch (error) {
    await store.updateOffer({
      offerId: offer.id,
      from: 'accepted',
      to: 'pending',
      resolved: false,
    });
    throw error;
  }

  const resolved = await store.updateOffer({
    offerId: offer.id,
    from: 'accepted',
    to: 'accepted',
    resultingTaskId: taskId,
    resolved: true,
  });

  await recordActivity(store, {
    teamId: offer.team_id,
    actorId: userId,
    targetId: offer.created_by,
    action: TEAM_ACTIVITY_ACTION.accepted,
    role: null,
  });

  return {
    ok: true,
    value: {
      taskId,
      offer: view(resolved ?? claimed),
    },
  };
}

/**
 * The target accepts an offer from Teams. The task is already in their Today;
 * this acknowledges it and marks the offer accepted.
 */
export async function acceptTaskOffer(
  store: TaskOfferStore,
  input: { userId: string; teamId: string; offerId: string }
): Promise<TeamServiceResult<{ taskId: string; offer: TaskOfferView }>> {
  const offer = await store.getOffer(input.offerId);
  if (!offer || offer.team_id !== input.teamId) {
    return fail(404, 'Offer not found.');
  }
  if (offer.target_user_id !== input.userId) {
    return fail(403, 'This task was offered to another person.');
  }
  if (offer.status !== 'pending') {
    return fail(409, 'This offer is no longer open.');
  }
  return markOfferAccepted(store, offer, input.userId);
}

/**
 * The receiver accepts a pushed task right in Today. One call acknowledges
 * the task and moves the same offer row from pending (Waiting) to accepted.
 * A repeated call is safe and returns the existing acknowledgement.
 */
export async function acknowledgePushedTask(
  store: TaskOfferStore,
  input: { userId: string; taskId: string }
): Promise<
  TeamServiceResult<{ taskId: string; acknowledgedAt: string; offer: TaskOfferView }>
> {
  const task = await store.getTask(input.taskId);
  if (!task) return fail(404, 'Task not found.');
  if (task.user_id !== input.userId) {
    return fail(403, 'This task is not yours.');
  }
  if (!task.team_offer_id) {
    return fail(400, 'This task is not waiting for accept.');
  }
  const offer = await store.getOffer(task.team_offer_id);
  if (!offer) return fail(404, 'Task offer not found.');
  if (offer.target_user_id !== input.userId) {
    return fail(403, 'This task was offered to another person.');
  }
  if (offer.status === 'declined' || offer.status === 'cancelled') {
    return fail(409, 'This task offer is no longer open.');
  }
  if (task.team_offer_acknowledged_at) {
    return {
      ok: true,
      value: {
        taskId: task.id,
        acknowledgedAt: task.team_offer_acknowledged_at,
        offer: view(offer),
      },
    };
  }

  let accepted: TaskOfferRow | null = null;
  if (offer.status === 'pending') {
    accepted = await store.updateOffer({
      offerId: offer.id,
      from: 'pending',
      to: 'accepted',
      resultingTaskId: task.id,
      resolved: true,
    });
    if (!accepted) return fail(409, 'This task offer is no longer open.');
  } else if (offer.status === 'accepted') {
    accepted = offer;
  } else {
    return fail(409, 'This task offer is no longer open.');
  }

  const acknowledgedAt = new Date().toISOString();
  try {
    const acked = await store.acknowledgeTask({
      taskId: task.id,
      userId: input.userId,
      acknowledgedAt,
    });
    if (!acked) throw new Error('The task could not be acknowledged.');
  } catch (error) {
    if (offer.status === 'pending') {
      await store.updateOffer({
        offerId: offer.id,
        from: 'accepted',
        to: 'pending',
        resolved: false,
      });
    }
    throw error;
  }

  await recordActivity(store, {
    teamId: offer.team_id,
    actorId: input.userId,
    targetId: offer.created_by,
    action: TEAM_ACTIVITY_ACTION.accepted,
    role: null,
  });

  return {
    ok: true,
    value: {
      taskId: task.id,
      acknowledgedAt,
      offer: view(accepted),
    },
  };
}

/**
 * The receiver declines a pushed task right in Today (for example from the
 * task's Delete control). One call turns the offer from pending to declined,
 * returns a moved original task to its sender, or removes a fresh task, and
 * records the decline for the sender. The sender's original task is restored,
 * never deleted.
 */
export async function declinePushedTask(
  store: TaskOfferStore,
  input: { userId: string; taskId: string }
): Promise<TeamServiceResult<{ taskId: string; offer: TaskOfferView }>> {
  const task = await store.getTask(input.taskId);
  if (!task) return fail(404, 'Task not found.');
  if (task.user_id !== input.userId) {
    return fail(403, 'This task is not yours.');
  }
  if (!task.team_offer_id) {
    return fail(400, 'This task is not waiting for accept.');
  }
  const offer = await store.getOffer(task.team_offer_id);
  if (!offer) return fail(404, 'Task offer not found.');
  if (offer.target_user_id !== input.userId) {
    return fail(403, 'This task was offered to another person.');
  }
  if (offer.status !== 'pending') {
    return fail(409, 'This task offer is no longer open.');
  }
  const declined = await declineTaskOffer(store, {
    userId: input.userId,
    teamId: offer.team_id,
    offerId: offer.id,
  });
  if (!declined.ok) return declined;
  return { ok: true, value: { taskId: task.id, offer: declined.value } };
}

/** The target turns an offer down. Only the target can do this. */
export async function declineTaskOffer(
  store: TaskOfferStore,
  input: { userId: string; teamId: string; offerId: string }
): Promise<TeamServiceResult<TaskOfferView>> {
  const offer = await store.getOffer(input.offerId);
  if (!offer || offer.team_id !== input.teamId) {
    return fail(404, 'Offer not found.');
  }
  if (offer.target_user_id !== input.userId) {
    return fail(403, 'This task was offered to another person.');
  }

  const declined = await store.updateOffer({
    offerId: offer.id,
    from: 'pending',
    to: 'declined',
    resolved: true,
  });
  if (!declined) return fail(409, 'This offer is no longer open.');

  await withdrawPushedTask(store, declined);

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.userId,
    targetId: offer.created_by,
    action: TEAM_ACTIVITY_ACTION.declined,
    role: null,
  });

  return { ok: true, value: view(declined) };
}

/** The sender or a manager withdraws an open offer. */
export async function cancelTaskOffer(
  store: TaskOfferStore,
  input: { actorId: string; teamId: string; offerId: string }
): Promise<TeamServiceResult<TaskOfferView>> {
  const offer = await store.getOffer(input.offerId);
  if (!offer || offer.team_id !== input.teamId) {
    return fail(404, 'Offer not found.');
  }

  const standing = await readStanding(store, input.teamId, input.actorId);
  if (!standing) return fail(404, 'Team not found.');
  if (offer.created_by !== input.actorId && !standing.canManage) {
    return fail(403, 'Only the sender or a manager can cancel this offer.');
  }

  const cancelled = await store.updateOffer({
    offerId: offer.id,
    from: 'pending',
    to: 'cancelled',
    resolved: true,
  });
  if (!cancelled) return fail(409, 'This offer is no longer open.');

  await withdrawPushedTask(store, cancelled);

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.actorId,
    targetId: offer.target_user_id,
    action: TEAM_ACTIVITY_ACTION.cancelled,
    role: null,
  });

  return { ok: true, value: view(cancelled) };
}

/**
 * The offers to show on the team screen: those sent to the caller, and those
 * the caller sent. Open offers come first, then the newest.
 */
export async function listTaskOffers(
  store: TaskOfferStore,
  input: { userId: string; teamId: string }
): Promise<
  TeamServiceResult<{ incoming: TaskOfferView[]; sent: TaskOfferView[] }>
> {
  const standing = await readStanding(store, input.teamId, input.userId);
  if (!standing) return fail(404, 'Team not found.');

  const rows = await store.listOffers(input.teamId);
  const mine = rows.filter(
    (row) =>
      row.target_user_id === input.userId || row.created_by === input.userId
  );
  if (mine.length === 0) return { ok: true, value: { incoming: [], sent: [] } };

  const identities = await store.getUserIdentities([
    ...new Set(mine.flatMap((row) => [row.created_by, row.target_user_id])),
  ]);
  const identityById = new Map(identities.map((row) => [row.userId, row]));
  const nameOf = (userId: string) => {
    const identity = identityById.get(userId);
    return identity?.displayName || identity?.email || null;
  };

  const views = mine
    .filter((row) => isOfferStatus(row.status))
    .map((row) =>
      view(row, {
        createdByName: nameOf(row.created_by),
        targetName: nameOf(row.target_user_id),
      })
    )
    .sort(
      (a, b) =>
        Number(b.status === 'pending') - Number(a.status === 'pending') ||
        b.createdAt.localeCompare(a.createdAt)
    );

  return {
    ok: true,
    value: {
      incoming: views.filter((row) => row.targetUserId === input.userId),
      sent: views.filter((row) => row.createdById === input.userId),
    },
  };
}

function view(
  row: TaskOfferRow,
  names?: { createdByName: string | null; targetName: string | null }
): TaskOfferView {
  const status = isOfferStatus(row.status) ? row.status : 'pending';
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    suggestedMins: row.suggested_mins,
    status,
    createdAt: row.created_at,
    createdById: row.created_by,
    createdByName: names?.createdByName ?? null,
    targetUserId: row.target_user_id,
    targetName: names?.targetName ?? null,
    statusLabel: STATUS_LABEL[status],
    taskId: row.resulting_task_id,
  };
}

/**
 * The dashboard read: managers see every offer in their team, while a plain
 * member sees their own offers. The existing list shape stays the same for
 * the old screen and tests.
 */
export async function listTeamOffersBoard(
  store: TaskOfferStore,
  input: { userId: string; teamId: string }
): Promise<
  TeamServiceResult<{
    incoming: TaskOfferView[];
    sent: TaskOfferView[];
    all: TaskOfferView[];
  }>
> {
  const standing = await readStanding(store, input.teamId, input.userId);
  if (!standing) return fail(404, 'Team not found.');

  const rows = (await store.listOffers(input.teamId)).filter((row) =>
    standing.canManage
      ? true
      : row.target_user_id === input.userId || row.created_by === input.userId
  );
  if (rows.length === 0) {
    return { ok: true, value: { incoming: [], sent: [], all: [] } };
  }

  const identities = await store.getUserIdentities([
    ...new Set(rows.flatMap((row) => [row.created_by, row.target_user_id])),
  ]);
  const identityById = new Map(identities.map((row) => [row.userId, row]));
  const nameOf = (userId: string) => {
    const identity = identityById.get(userId);
    return identity?.displayName || identity?.email || null;
  };

  const views = rows
    .filter((row) => isOfferStatus(row.status))
    .map((row) =>
      view(row, {
        createdByName: nameOf(row.created_by),
        targetName: nameOf(row.target_user_id),
      })
    )
    .sort(
      (a, b) =>
        Number(b.status === 'pending') - Number(a.status === 'pending') ||
        b.createdAt.localeCompare(a.createdAt)
    );

  return {
    ok: true,
    value: {
      incoming: views.filter((row) => row.targetUserId === input.userId),
      sent: views.filter((row) => row.createdById === input.userId),
      all: views,
    },
  };
}
