import { describe, expect, it, vi } from 'vitest';
import { batchUserIdentities } from '@/lib/server/batchUserIdentities';

describe('batchUserIdentities', () => {
  it('uses one listUsers call for many user ids', async () => {
    const listUsers = vi.fn(async () => ({
      data: {
        users: [
          { id: 'u1', email: 'one@example.com', user_metadata: { full_name: 'One' } },
          { id: 'u2', email: 'two@example.com', user_metadata: { name: 'Two' } },
          { id: 'other', email: 'other@example.com', user_metadata: {} },
        ],
        nextPage: null,
      },
      error: null,
    }));
    const getUserById = vi.fn();
    const admin = { auth: { admin: { listUsers, getUserById } } } as any;

    const rows = await batchUserIdentities(admin, ['u1', 'u2', 'u1']);

    expect(listUsers).toHaveBeenCalledTimes(1);
    expect(getUserById).not.toHaveBeenCalled();
    expect(rows).toEqual([
      { userId: 'u1', email: 'one@example.com', displayName: 'One' },
      { userId: 'u2', email: 'two@example.com', displayName: 'Two' },
    ]);
  });

  it('falls back to parallel per-id reads when listUsers is absent', async () => {
    let inFlight = 0;
    let peak = 0;
    const getUserById = vi.fn(async (id: string) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return {
        data: { user: { id, email: `${id}@example.com`, user_metadata: {} } },
        error: null,
      };
    });
    const admin = { auth: { admin: { getUserById } } } as any;

    const rows = await batchUserIdentities(admin, ['u1', 'u2', 'u3']);

    expect(getUserById).toHaveBeenCalledTimes(3);
    expect(peak).toBe(3);
    expect(rows.map((row) => row.email)).toEqual(['u1@example.com', 'u2@example.com', 'u3@example.com']);
  });
});
