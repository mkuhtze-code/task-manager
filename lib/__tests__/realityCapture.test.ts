import { describe, expect, it } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { tasksForRealityCheck } from '@/lib/realityCapture';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    text: 'Update website',
    status: 'pending',
    source: 'came_up',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    order_index: 0,
    created_at: '2026-10-20T09:00:00.000Z',
    surface_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    ...overrides,
  };
}

describe('tasksForRealityCheck', () => {
  it('excludes completed and future-scheduled tasks while keeping today and unscheduled work', () => {
    const today = '2026-10-25';
    const tasks = [
      task({ id: 'unscheduled', surface_date: null }),
      task({ id: 'today', surface_date: today }),
      task({ id: 'future', surface_date: '2026-10-26' }),
      task({ id: 'done', status: 'done', surface_date: today }),
    ];

    expect(tasksForRealityCheck(tasks, today).map((item) => item.id)).toEqual([
      'unscheduled',
      'today',
    ]);
  });

  it('normalizes date-time values before deciding whether work is scheduled later', () => {
    const today = '2026-10-25';
    const tasks = [
      task({ id: 'today-datetime', surface_date: '2026-10-25T15:00:00.000Z' }),
      task({ id: 'future-datetime', surface_date: '2026-10-26T09:00:00.000Z' }),
    ];

    expect(tasksForRealityCheck(tasks, today).map((item) => item.id)).toEqual([
      'today-datetime',
    ]);
  });
});
