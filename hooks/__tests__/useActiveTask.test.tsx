// @vitest-environment happy-dom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const maybeSingle = vi.fn();

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            not: () => ({
              order: () => ({
                limit: () => ({ maybeSingle: () => maybeSingle() }),
              }),
            }),
          }),
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/activeTimerNotify', () => ({
  clearActiveTimerNotification: vi.fn(),
  showActiveTimerNotification: vi.fn(),
}));

import { useActiveTask } from '../useActiveTask';

it('gives the fetched active task to every mounted hook', async () => {
  maybeSingle.mockResolvedValue({
    data: {
      id: 'task-1',
      text: 'Site visit',
      estimate_mins: 90,
      logged_mins: 0,
      started_at: '2026-03-02T08:30:00.000Z',
      user_id: 'user-1',
    },
    error: null,
  });

  const first = renderHook(() => useActiveTask());
  const second = renderHook(() => useActiveTask());

  await waitFor(() => {
    expect(first.result.current.task?.id).toBe('task-1');
    expect(second.result.current.task?.id).toBe('task-1');
  });
});
