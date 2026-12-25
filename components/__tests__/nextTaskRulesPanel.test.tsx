// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ui/confirm', () => ({ requestConfirm: confirmMock }));

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  order: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({ supabase: { from: mocks.from } }));

import NextTaskRulesPanel from '@/components/NextTaskRulesPanel';

const initialRule = {
  id: 'rule-1',
  user_id: 'user-1',
  before_task_id: 'task-b',
  after_task_id: 'task-a',
  before_label: 'Call supplier',
  after_label: 'Check quote',
  evidence_count: 3,
  created_at: '2026-12-16T00:00:00.000Z',
  updated_at: '2026-12-16T00:00:00.000Z',
};

afterEach(() => {
  confirmMock.mockReset();
  confirmMock.mockResolvedValue(true);
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup() {
  mocks.order.mockResolvedValue({ data: [initialRule], error: null });
  mocks.update.mockImplementation((payload: Record<string, unknown>) => ({
    eq: () => ({
      eq: () => ({
        select: () => ({
          maybeSingle: async () => ({
            data: { ...initialRule, ...payload },
            error: null,
          }),
        }),
      }),
    }),
  }));
  mocks.remove.mockReturnValue({
    eq: () => ({
      eq: async () => ({ error: null }),
    }),
  });
  mocks.from.mockImplementation((table: string) => {
    if (table !== 'next_task_rules') throw new Error('unexpected table ' + table);
    return {
      select: () => ({
        eq: () => ({
          order: mocks.order,
        }),
      }),
      update: mocks.update,
      delete: mocks.remove,
    };
  });
}

describe('Preferences learned work-order rules', () => {
  it('shows each plain rule with its evidence count', async () => {
    setup();
    render(<NextTaskRulesPanel userId="user-1" />);

    expect(await screen.findByText('Call supplier')).toBeTruthy();
    expect(screen.getByText(/before/)).toBeTruthy();
    expect(screen.getByText('Check quote')).toBeTruthy();
    expect(screen.getByText(/3 times/)).toBeTruthy();
    expect(mocks.order).toHaveBeenCalled();
  });

  it('lets the owner reverse a rule and shows the reversed direction', async () => {
    setup();
    render(<NextTaskRulesPanel userId="user-1" />);
    await screen.findByText('Call supplier');

    fireEvent.click(screen.getByRole('button', { name: /Reverse order rule Call supplier before Check quote/ }));

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      before_task_id: 'task-a',
      after_task_id: 'task-b',
      before_label: 'Check quote',
      after_label: 'Call supplier',
    })));
    expect(await screen.findByText(/Reversed/)).toBeTruthy();
  });

  it('lets the owner remove a rule and shows the empty state', async () => {
    setup();
    render(<NextTaskRulesPanel userId="user-1" />);
    await screen.findByText('Call supplier');
    confirmMock.mockResolvedValueOnce(true);

    const remove = screen.getByRole('button', { name: /Remove order rule Call supplier before Check quote/ });
    expect(remove.className).toContain('btn-danger');
    fireEvent.click(remove);

    await waitFor(() => expect(mocks.remove).toHaveBeenCalled());
    expect(await screen.findByText(/Nothing learned yet/)).toBeTruthy();
    expect(screen.queryByText('Call supplier')).toBeNull();
  });

  it('does not remove a rule when the confirmation is cancelled', async () => {
    setup();
    render(<NextTaskRulesPanel userId="user-1" />);
    await screen.findByText('Call supplier');
    confirmMock.mockResolvedValueOnce(false);

    fireEvent.click(screen.getByRole('button', { name: /Remove order rule Call supplier before Check quote/ }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());

    expect(mocks.remove).not.toHaveBeenCalled();
    expect(screen.getByText('Call supplier')).toBeTruthy();
  });

  it('keeps the earlier rule and reports an edit failure', async () => {
    setup();
    mocks.remove.mockReturnValue({
      eq: () => ({
        eq: async () => ({ error: { message: 'not allowed' } }),
      }),
    });
    render(<NextTaskRulesPanel userId="user-1" />);
    await screen.findByText('Call supplier');
    confirmMock.mockResolvedValueOnce(true);

    fireEvent.click(screen.getByRole('button', { name: /Remove order rule Call supplier before Check quote/ }));

    expect(await screen.findByText(/Could not remove that rule/)).toBeTruthy();
    expect(screen.getByText('Call supplier')).toBeTruthy();
  });
});
