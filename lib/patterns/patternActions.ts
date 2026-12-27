/**
 * Close the loop on a pattern: apply one real change, or undo it.
 *
 * All writes are owner-scoped. The caller passes the signed-in client and
 * user id. Every function returns a plain result and never throws, so a
 * missing migration or offline phone leaves the page calm.
 */

import type { PatternAction, PatternActionRow, PatternCard } from './generatePatterns';

export type PatternClient = { from: (table: string) => any };

export type ActionResult = {
  ok: boolean;
  row?: PatternActionRow;
  taskId?: string | null;
  error?: string;
};

function errorText(error: unknown): string {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message ?? 'Unknown error');
  }
  return 'Unknown error';
}

export async function loadPatternActions(
  client: PatternClient,
  userId: string
): Promise<PatternActionRow[]> {
  try {
    const result = (await client
      .from('pattern_actions')
      .select('*')
      .eq('user_id', userId)
      .eq('active', true)) as { data?: unknown; error?: unknown };
    if (result.error) return [];
    return Array.isArray(result.data) ? (result.data as PatternActionRow[]) : [];
  } catch {
    // Table not migrated yet, or offline. The page still works without memory.
    return [];
  }
}

async function upsertAction(
  client: PatternClient,
  userId: string,
  card: Pick<PatternCard, 'id' | 'label' | 'claim' | 'consequence' | 'action'>,
  kind: string,
  summary: string,
  payload: Record<string, unknown>
): Promise<ActionResult> {
  const body = {
    user_id: userId,
    pattern_key: card.id,
    kind,
    label: card.label,
    summary,
    payload,
    active: true,
    updated_at: new Date().toISOString(),
  };
  try {
    const result = (await client
      .from('pattern_actions')
      .upsert(body, { onConflict: 'user_id,pattern_key' })
      .select('*')
      .single()) as { data?: unknown; error?: unknown };
    if (result.error) return { ok: false, error: errorText(result.error) };
    return { ok: true, row: result.data as PatternActionRow };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

export async function applyPatternAction(params: {
  client: PatternClient;
  userId: string;
  card: Pick<PatternCard, 'id' | 'label' | 'claim' | 'consequence' | 'action'>;
  action?: PatternAction;
}): Promise<ActionResult> {
  const { client, userId, card } = params;
  const action = params.action ?? card.action;
  const basePayload = {
    ...action.payload,
    claim: card.claim,
    consequence: card.consequence,
  };

  if (action.kind === 'duration_rule') {
    const mins = typeof action.payload.mins === 'number' ? action.payload.mins : 0;
    const label = typeof action.payload.label === 'string' ? action.payload.label : card.label;
    const summary = `Capture now offers ${formatMins(mins)} for ${label.toLowerCase()}.`;
    return upsertAction(client, userId, card, 'duration_rule', summary, basePayload);
  }

  if (action.kind === 'weekday_task') {
    const text = typeof action.payload.text === 'string' ? action.payload.text : `Plan ${card.label}`;
    const mins = typeof action.payload.mins === 'number' ? action.payload.mins : 60;
    const date = typeof action.payload.date === 'string' ? action.payload.date : null;
    const intendedTime =
      typeof action.payload.intended_time === 'string' && /^\d{2}:\d{2}$/.test(action.payload.intended_time)
        ? action.payload.intended_time
        : null;
    if (!date) return { ok: false, error: 'No day was chosen for this task.' };

    let taskId: string | null = null;
    try {
      const inserted = (await client
        .from('tasks')
        .insert({
          user_id: userId,
          text,
          estimate_mins: mins,
          surface_date: date,
          source: 'planned',
          status: 'pending',
          ...(intendedTime ? { intended_time: intendedTime } : {}),
        })
        .select('id')
        .single()) as { data?: unknown; error?: unknown };
      if (inserted.error) return { ok: false, error: errorText(inserted.error) };
      const id = (inserted.data as { id?: unknown } | null)?.id;
      taskId = typeof id === 'string' ? id : null;
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
    if (!taskId) return { ok: false, error: 'The task was not saved.' };

    const dateLabel = new Date(`${date}T12:00:00.000Z`).toLocaleDateString('en-NZ', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    const summary = `Planned “${text}” for ${dateLabel}${intendedTime ? ` at ${intendedTime}` : ''}, ${formatMins(mins)}.`;
    const result = await upsertAction(client, userId, card, 'weekday_task', summary, {
      ...basePayload,
      task_id: taskId,
    });
    if (!result.ok) {
      // Never leave an orphan task the owner cannot undo from the pattern.
      try {
        await client.from('tasks').delete().eq('id', taskId).eq('user_id', userId);
      } catch {
        /* best effort rollback */
      }
      return result;
    }
    return { ...result, taskId };
  }

  // Dismiss as not true — quiet archive, restorable.
  const summary = 'Hidden from Patterns. You can restore it any time.';
  return upsertAction(client, userId, card, 'dismissed', summary, basePayload);
}

export async function undoPatternAction(params: {
  client: PatternClient;
  userId: string;
  action: PatternActionRow;
}): Promise<ActionResult> {
  const { client, userId, action } = params;
  try {
    if (action.kind === 'weekday_task') {
      const taskId =
        typeof action.payload?.task_id === 'string' ? action.payload.task_id : null;
      if (taskId) {
        const deletedTask = (await client
          .from('tasks')
          .delete()
          .eq('id', taskId)
          .eq('user_id', userId)) as { error?: unknown };
        if (deletedTask.error) {
          return { ok: false, error: errorText(deletedTask.error) };
        }
      }
    }
    const deleted = (await client
      .from('pattern_actions')
      .delete()
      .eq('id', action.id)
      .eq('user_id', userId)) as { error?: unknown };
    if (deleted.error) return { ok: false, error: errorText(deleted.error) };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

function formatMins(mins: number): string {
  const m = Math.max(1, Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (rest === 0) return `${h}h`;
  if (rest >= 55) return `${h + 1}h`;
  return `${h}h ${rest}m`;
}
