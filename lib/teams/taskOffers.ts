/**
 * Task offers: one person offers a task to one teammate.
 *
 * A manager offers a task with a title, optional notes and an optional time
 * estimate. The task is not real for the target until they accept it: only
 * then does a task row appear in their own list. A declined, cancelled or
 * accepted offer stays in the table as history.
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
  created_at: string;
  resolved_at: string | null;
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
  createTask(input: {
    userId: string;
    text: string;
    notes: string | null;
    estimateMins: number;
    createdVia: string;
  }): Promise<{ id: string }>;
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
  teamUrl: string;
};

export type TaskOfferNotifier = (offer: TaskOfferEmail) => Promise<void>;

const TITLE_MAX = 140;
const NOTES_MAX = 2000;
const DEFAULT_ESTIMATE_MINS = 15;
const MAX_ESTIMATE_MINS = 1440;

const STATUS_LABEL: Record<TaskOfferStatus, string> = {
  pending: 'Waiting for an answer',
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

/**
 * Offer one task to one active member. Only the owner or an admin may offer,
 * and nobody may offer a task to themselves.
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

  const offer = await store.insertOffer({
    team_id: input.teamId,
    created_by: input.actorId,
    target_user_id: input.targetUserId,
    title,
    notes,
    suggested_mins: mins,
  });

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

  // The offer row is saved first. A failed email never removes it.
  if (notify && targetIdentity?.email) {
    try {
      await notify({
        to: targetIdentity.email,
        teamName: standing.team.name,
        title,
        fromName:
          actorIdentity?.displayName || actorIdentity?.email || 'A teammate',
        teamUrl: `/teams/${input.teamId}`,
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
 * The target accepts an offer. The offer is claimed first, so two taps cannot
 * create two tasks. If the task write fails, the offer goes back to pending.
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

  const claimed = await store.updateOffer({
    offerId: offer.id,
    from: 'pending',
    to: 'accepted',
  });
  if (!claimed) return fail(409, 'This offer is no longer open.');

  let task: { id: string };
  try {
    task = await store.createTask({
      userId: input.userId,
      text: offer.title,
      notes: offer.notes,
      estimateMins: offer.suggested_mins ?? DEFAULT_ESTIMATE_MINS,
      createdVia: 'team_offer',
    });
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
    resultingTaskId: task.id,
    resolved: true,
  });

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.userId,
    targetId: offer.created_by,
    action: TEAM_ACTIVITY_ACTION.accepted,
    role: null,
  });

  return {
    ok: true,
    value: {
      taskId: task.id,
      offer: view(resolved ?? claimed),
    },
  };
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
