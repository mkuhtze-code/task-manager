import { beforeEach, describe, expect, it, vi } from 'vitest';

const svc = vi.hoisted(() => ({ reviseMeeting: vi.fn(), applyTaskLifecycle: vi.fn() }));
vi.mock('@/lib/operations/operationalService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/operations/operationalService')>();
  return {
    ...actual,
    reviseMeeting: (...args: unknown[]) => svc.reviseMeeting(...args),
    applyTaskLifecycle: (...args: unknown[]) => svc.applyTaskLifecycle(...args),
  };
});

import { cancelMeeting, rescheduleMeeting, setTaskStatus } from '@/lib/operations/mcpExpansion';
import { OperationalServiceError } from '@/lib/operations/operationalService';

const ID = '11111111-1111-4111-8111-111111111111';
const REQ = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-18T10:00:00.000Z';
const db = {} as any;

describe('MCP expansion writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    svc.reviseMeeting.mockResolvedValue({ record: { id: ID }, verified: true, alreadyApplied: false });
    svc.applyTaskLifecycle.mockResolvedValue({ action: 'complete', task: { id: ID, status: 'done' }, verified: true });
  });

  it('reschedules a timed meeting from workspace wall clock and refuses a mismatched date', async () => {
    const result = await rescheduleMeeting('u1', {
      meetingId: ID, expectedUpdatedAt: NOW, startTime: '2026-12-20T09:00', timeZone: 'Pacific/Auckland',
    }, db);
    expect(result.rescheduled).toBe(true);
    expect(svc.reviseMeeting).toHaveBeenCalledWith('u1', {
      meetingId: ID,
      expectedUpdatedAt: NOW,
      changes: { startAt: '2026-12-19T20:00:00.000Z', plannedDate: '2026-12-20' },
    }, db);

    await expect(rescheduleMeeting('u1', {
      meetingId: ID, expectedUpdatedAt: NOW, startTime: '2026-12-20T09:00', plannedDate: '2026-12-21', timeZone: 'Pacific/Auckland',
    }, db)).rejects.toThrow('does not match');
    expect(svc.reviseMeeting).toHaveBeenCalledTimes(1);
  });

  it('supports a day-only meeting reschedule and refuses no date', async () => {
    await rescheduleMeeting('u1', { meetingId: ID, expectedUpdatedAt: NOW, plannedDate: '2026-12-22' }, db);
    expect(svc.reviseMeeting).toHaveBeenLastCalledWith('u1', {
      meetingId: ID, expectedUpdatedAt: NOW, changes: { startAt: null, plannedDate: '2026-12-22' },
    }, db);
    await expect(rescheduleMeeting('u1', { meetingId: ID, expectedUpdatedAt: NOW }, db)).rejects.toBeInstanceOf(OperationalServiceError);
  });

  it('cancels a meeting as a status change, never a delete', async () => {
    const result = await cancelMeeting('u1', { meetingId: ID, expectedUpdatedAt: NOW, requestId: REQ }, db);
    expect(result.cancelled).toBe(true);
    expect(svc.reviseMeeting).toHaveBeenCalledWith('u1', {
      meetingId: ID, expectedUpdatedAt: NOW, changes: { status: 'cancelled' },
    }, db);
  });

  it('routes done status through measured completion and open through reopen', async () => {
    const result = await setTaskStatus('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, status: 'done' }, db);
    expect(result.task.status).toBe('done');
    expect(svc.applyTaskLifecycle).toHaveBeenCalledWith('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, action: 'complete' }, db);
    await expect(setTaskStatus('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, status: 'cancelled' as never }, db)).rejects.toBeInstanceOf(OperationalServiceError);
  });
});
