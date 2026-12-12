/**
 * One recovery contract for every mutation family.
 *
 * A write either reaches the server (`saved`), is durably kept on this device
 * for replay (`queued`), or is refused with nothing changed (`failed`). A
 * surface must never show a change as saved when only memory holds it.
 */

import { enqueueOp } from './queue';
import { flushSyncQueue } from './syncWorker';
import { makeClientOpId } from './types';
import type { OfflineEntityKind, SyncOpAction } from './types';

export type MutationState = 'saved' | 'queued' | 'failed';

export type MutationResult<T> = {
  state: MutationState;
  data: T | null;
  /** The reason the server or device gave. Never empty when state is failed. */
  error: string | null;
  /** Stable id used to replay this mutation. */
  clientOpId: string;
};

export function newRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function errorText(error: unknown): string {
  if (!error) return 'Unknown error';
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string') return error;
  const shaped = error as { message?: unknown; error_description?: unknown; hint?: unknown };
  const message = shaped.message ?? shaped.error_description ?? shaped.hint;
  if (typeof message === 'string' && message.trim()) return message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

/**
 * A retry can fix no connection, a timeout, a rate limit, or a server fault.
 * A rejected change (bad input, no permission) must not sit in the queue as if
 * waiting would help.
 */
export function isRetryableFailure(error: unknown): boolean {
  const shaped = (error ?? {}) as { status?: unknown; statusCode?: unknown };
  const status = Number(shaped.status ?? shaped.statusCode ?? NaN);
  if (Number.isFinite(status) && status > 0) {
    if (status === 408 || status === 429) return true;
    if (status >= 500) return true;
    if (status >= 400) return false;
  }
  const message = errorText(error);
  if (/\b(408|429|5\d\d)\b/.test(message)) return true;
  if (/\b(400|401|403|404|409|413|422)\b/.test(message)) return false;
  // Unknown failures are kept, not dropped: a lost change is worse than a
  // change that waits and reports that it could not sync.
  return true;
}

export function mutationNotice(
  result: Pick<MutationResult<unknown>, 'state' | 'error'>,
  subject: string
): string | null {
  if (result.state === 'queued') {
    return `${subject} is saved on this device. It will sync when the connection returns.`;
  }
  if (result.state === 'failed') {
    return `${subject} was not saved. ${result.error ?? 'Try again.'}`;
  }
  return null;
}

/**
 * Try the server once. On a retryable failure, keep the change in the durable
 * queue under one client operation id, so retries cannot create a second row.
 */
export async function commitWithRecovery<T>(input: {
  userId: string;
  entity: OfflineEntityKind;
  action: SyncOpAction;
  entityId?: string | null;
  payload: Record<string, unknown>;
  send: () => Promise<T>;
  clientOpId?: string;
}): Promise<MutationResult<T>> {
  const clientOpId = input.clientOpId || makeClientOpId(input.entity);
  try {
    const data = await input.send();
    return { state: 'saved', data, error: null, clientOpId };
  } catch (error) {
    const message = errorText(error);
    if (!isRetryableFailure(error)) {
      return { state: 'failed', data: null, error: message, clientOpId };
    }
    try {
      enqueueOp(input.userId, {
        entity: input.entity,
        action: input.action,
        entityId: input.entityId ?? null,
        payload: input.payload,
        clientOpId,
      });
    } catch (queueError) {
      return { state: 'failed', data: null, error: errorText(queueError), clientOpId };
    }
    return { state: 'queued', data: null, error: message, clientOpId };
  }
}

/** Retry every queued change now. Returns what reached the server. */
export function retryQueuedMutations(
  userId: string
): Promise<{ flushed: number; failed: number }> {
  return flushSyncQueue(userId);
}
