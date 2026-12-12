import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  commitWithRecovery,
  isRetryableFailure,
  mutationNotice,
  retryQueuedMutations,
  type MutationResult,
} from '../recovery';
import { enqueueOp, listPendingOps, loadQueue } from '../queue';
import { queuedJobs } from '../entityQueue';
import { registerSyncHandler } from '../syncWorker';
import {
  clearCaptureDraft,
  loadCaptureDraft,
  saveCaptureDraft,
} from '../captureDraft';

function installStorage(options: { failWrites?: boolean } = {}) {
  const store = new Map<string, string>();
  // @ts-expect-error test polyfill
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (options.failWrites) throw new Error('quota exceeded');
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  // @ts-expect-error test polyfill
  globalThis.window = globalThis;
  return store;
}

beforeEach(() => {
  vi.restoreAllMocks();
  installStorage();
});

function networkError(message = 'Failed to fetch'): Error & { status?: number } {
  const error = new Error(message) as Error & { status?: number };
  return error;
}

describe('one recovery contract for every mutation family', () => {
  it('reports saved only after the server accepts the write', async () => {
    const result = await commitWithRecovery({
      userId: 'u1',
      entity: 'job',
      action: 'upsert',
      entityId: 'j1',
      payload: { id: 'j1', name: 'Loft' },
      send: async () => ({ id: 'j1' }),
    });

    expect(result.state).toBe('saved');
    expect(result.data).toEqual({ id: 'j1' });
    expect(listPendingOps('u1')).toHaveLength(0);
  });

  it('keeps a job on this device when the connection fails, and replays it once', async () => {
    const result = await commitWithRecovery({
      userId: 'u1',
      entity: 'job',
      action: 'upsert',
      entityId: 'job-1',
      clientOpId: 'job-create-1',
      payload: { id: 'job-1', name: 'Angela Street remodel' },
      send: async () => {
        throw networkError();
      },
    });

    expect(result.state).toBe('queued');
    expect(loadQueue('u1')).toHaveLength(1);
    expect(queuedJobs('u1').map((job) => job.name)).toEqual(['Angela Street remodel']);

    // A second attempt with the same operation id must not add a second job.
    await commitWithRecovery({
      userId: 'u1',
      entity: 'job',
      action: 'upsert',
      entityId: 'job-1',
      clientOpId: 'job-create-1',
      payload: { id: 'job-1', name: 'Angela Street remodel' },
      send: async () => {
        throw networkError();
      },
    });
    expect(loadQueue('u1')).toHaveLength(1);
  });

  it('does not queue a change the server refused', async () => {
    const rejected = Object.assign(new Error('invalid input syntax'), { status: 422 });
    const result = await commitWithRecovery({
      userId: 'u1',
      entity: 'meeting',
      action: 'upsert',
      entityId: 'm1',
      payload: { id: 'm1' },
      send: async () => {
        throw rejected;
      },
    });

    expect(result.state).toBe('failed');
    expect(result.error).toContain('invalid input');
    expect(listPendingOps('u1')).toHaveLength(0);
    expect(isRetryableFailure(rejected)).toBe(false);
  });

  it('reports failed when the device refuses to keep the change', async () => {
    installStorage({ failWrites: true });
    const result = await commitWithRecovery({
      userId: 'u1',
      entity: 'task',
      action: 'update',
      entityId: 't1',
      payload: { id: 't1', text: 'New words' },
      send: async () => {
        throw networkError();
      },
    });

    expect(result.state).toBe('failed');
    expect(result.error).toMatch(/could not save this change locally/i);
    expect(loadQueue('u1')).toHaveLength(0);
  });

  it('replays a queued change after a forced sync failure', async () => {
    registerSyncHandler('collection', async () => {
      throw networkError('network down');
    });
    enqueueOp('u-retry', {
      entity: 'collection',
      action: 'update',
      entityId: 'c1',
      clientOpId: 'collection-1',
      payload: { id: 'c1', name: 'Sites' },
    });

    const failed = await retryQueuedMutations('u-retry');
    expect(failed).toEqual({ flushed: 0, failed: 1 });
    expect(loadQueue('u-retry')[0].status).toBe('failed');

    registerSyncHandler('collection', async () => {});
    const recovered = await retryQueuedMutations('u-retry');
    expect(recovered.flushed).toBe(1);
    expect(listPendingOps('u-retry')).toHaveLength(0);
  });

  it('gives every family the same pending, saved, failed and retry wording', () => {
    const queued: MutationResult<unknown> = { state: 'queued', data: null, error: 'offline', clientOpId: 'x' };
    const failed: MutationResult<unknown> = { state: 'failed', data: null, error: 'quota exceeded', clientOpId: 'x' };
    const saved: MutationResult<unknown> = { state: 'saved', data: null, error: null, clientOpId: 'x' };

    expect(mutationNotice(saved, 'The job')).toBeNull();
    expect(mutationNotice(queued, 'The job')).toMatch(/saved on this device.*sync/i);
    expect(mutationNotice(failed, 'The job')).toMatch(/not saved.*quota exceeded/i);
  });
});

describe('family: task', () => {
  it('marks a task change failed, not queued, when local storage refuses it', async () => {
    installStorage({ failWrites: true });
    const result = await commitWithRecovery({
      userId: 'u-task',
      entity: 'task',
      action: 'update',
      entityId: 't1',
      payload: { id: 't1', status: 'done' },
      send: async () => {
        throw networkError();
      },
    });

    expect(result.state).toBe('failed');
    expect(listPendingOps('u-task')).toHaveLength(0);
  });

  it('keeps a completed task once when the remote write fails', async () => {
    const result = await commitWithRecovery({
      userId: 'u-task',
      entity: 'task',
      action: 'update',
      entityId: 't1',
      clientOpId: 'task-complete-1',
      payload: { id: 't1', status: 'done' },
      send: async () => {
        throw networkError();
      },
    });

    expect(result.state).toBe('queued');
    expect(listPendingOps('u-task')).toHaveLength(1);
  });
});

describe('family: job', () => {
  it('hides a queued job deletion from the waiting list', () => {
    enqueueOp('u-job', {
      entity: 'job',
      action: 'upsert',
      entityId: 'j1',
      payload: { id: 'j1', name: 'Loft' },
    });
    expect(queuedJobs('u-job')).toHaveLength(1);

    enqueueOp('u-job', {
      entity: 'job',
      action: 'delete',
      entityId: 'j1',
      payload: { id: 'j1' },
    });
    expect(queuedJobs('u-job')).toHaveLength(0);
  });
});

describe('family: meeting', () => {
  it('keeps one meeting create under one operation id', () => {
    const payload = { id: 'm1', text: 'Supplier call', user_id: 'u-meeting' };
    enqueueOp('u-meeting', {
      entity: 'meeting',
      action: 'upsert',
      entityId: 'm1',
      clientOpId: 'meeting-1',
      payload,
    });
    enqueueOp('u-meeting', {
      entity: 'meeting',
      action: 'upsert',
      entityId: 'm1',
      clientOpId: 'meeting-1',
      payload,
    });
    expect(listPendingOps('u-meeting')).toHaveLength(1);
    expect(loadQueue('u-meeting')[0].payload).toEqual(payload);
  });
});

describe('family: travel', () => {
  it('keeps one activity when the same client operation retries, then recovers', async () => {
    const payload = { id: 'a1', trip_day_id: 'd1', text: 'Site visit', user_id: 'u-travel' };
    registerSyncHandler('travel', async () => {
      throw networkError('network down');
    });

    const first = await commitWithRecovery({
      userId: 'u-travel',
      entity: 'travel',
      action: 'upsert',
      entityId: 'a1',
      clientOpId: 'travel-1',
      payload,
      send: async () => {
        throw networkError();
      },
    });
    expect(first.state).toBe('queued');

    await commitWithRecovery({
      userId: 'u-travel',
      entity: 'travel',
      action: 'upsert',
      entityId: 'a1',
      clientOpId: 'travel-1',
      payload,
      send: async () => {
        throw networkError();
      },
    });
    expect(listPendingOps('u-travel')).toHaveLength(1);

    const failed = await retryQueuedMutations('u-travel');
    expect(failed.failed).toBe(1);

    registerSyncHandler('travel', async () => {});
    const recovered = await retryQueuedMutations('u-travel');
    expect(recovered.flushed).toBe(1);
    expect(listPendingOps('u-travel')).toHaveLength(0);
  });
});

describe('family: capture draft', () => {
  it('keeps the draft across a reload and clears it after commit', () => {
    expect(saveCaptureDraft('u-draft', 'Call the supplier about Friday')).toBe('saved');
    expect(loadCaptureDraft('u-draft')).toBe('Call the supplier about Friday');

    clearCaptureDraft('u-draft');
    expect(loadCaptureDraft('u-draft')).toBe('');
  });

  it('reports failed and keeps no false copy when the device refuses the draft', () => {
    installStorage({ failWrites: true });
    expect(saveCaptureDraft('u-draft', 'Words worth keeping')).toBe('failed');
    expect(loadCaptureDraft('u-draft')).toBe('');
  });
});
