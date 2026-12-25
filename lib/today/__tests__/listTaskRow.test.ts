import { describe, expect, it } from 'vitest';
import { LIST_TASK_MARKER, isListTask } from '@/lib/speech/taskListBridge';
import { isScheduledForLater } from '@/lib/timeFormat';
import { buildListTaskInsert } from '../listTaskRow';

describe('Captured list task row', () => {
  it('marks the task as a list and places it on Today', () => {
    const today = '2026-12-25';
    const row = buildListTaskInsert({
      userId: 'user-1',
      title: 'Shopping',
      orderIndex: 4,
      today,
      originalInput: 'Shopping list: Wet, forget',
    });

    expect(row.info).toBe(LIST_TASK_MARKER);
    expect(row.surface_date).toBe(today);
    expect(row.estimate_mins).toBe(0);
    expect(isListTask({ id: 'list-1', text: 'Shopping', info: String(row.info) } as never)).toBe(true);
    expect(isScheduledForLater({ surface_date: String(row.surface_date) } as never, today)).toBe(false);
  });

  it('keeps a retry idempotency ID on the inserted row', () => {
    const row = buildListTaskInsert({
      userId: 'user-1',
      title: 'Shopping',
      orderIndex: 1,
      today: '2026-12-25',
      idempotencyTaskId: '00000000-0000-4000-8000-000000000123',
    });

    expect(row.id).toBe('00000000-0000-4000-8000-000000000123');
  });
});
