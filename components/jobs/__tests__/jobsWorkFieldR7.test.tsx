// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Job } from '@/lib/jobTypes';
import type { Task } from '@/lib/taskTypes';
import { JobsWorkField } from '@/components/jobs/JobsWorkField';

afterEach(() => cleanup());

const today = '2026-11-03';
const job = (id: string, name: string, scheduled_date?: string): Job => ({
  id,
  name,
  client: 'Morgan',
  location_text: 'Devonport',
  lat: null,
  lng: null,
  created_at: '2026-10-01T00:00:00.000Z',
  scheduled_date,
});

const task = (id: string, text: string, status: 'open' | 'done', extra: Partial<Task> = {}) =>
  ({ id, text, status, ...extra }) as unknown as Task;

describe('JobsWorkField R7 composition', () => {
  it('organizes existing jobs by Today connection, open continuation, and completion', () => {
    const onDay = job('job-today', 'Harbour renovation', today);
    const continuing = job('job-open', 'Kitchen refit');
    const closed = job('job-done', 'Completed deck');
    const { container } = render(
      <JobsWorkField
        jobs={[onDay, continuing, closed]}
        todayStr={today}
        tasksByJob={{
          'job-today': [task('task-1', 'Confirm access', 'open', { due_today: true })],
          'job-open': [task('task-2', 'Order materials', 'open')],
          'job-done': [task('task-3', 'Finish decking', 'done')],
        }}
        evidenceByJob={{
          'job-today': { files: 1, photos: 2, observations: 0, meetings: 1, siteDays: 0 },
        }}
      />
    );

    expect(screen.getByRole('heading', { name: 'On the day' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Continuing' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Closed out' })).toBeTruthy();

    const todayObject = container.querySelector('[data-job-id="job-today"]') as HTMLAnchorElement;
    const openObject = container.querySelector('[data-job-id="job-open"]') as HTMLAnchorElement;
    const closedObject = container.querySelector('[data-job-id="job-done"]') as HTMLAnchorElement;
    expect(todayObject.getAttribute('href')).toBe('/jobs/job-today');
    expect(todayObject.closest('[data-work-state]')?.getAttribute('data-work-state')).toBe('today');
    expect(openObject.closest('[data-work-state]')?.getAttribute('data-work-state')).toBe('open');
    expect(closedObject.closest('[data-work-state]')?.getAttribute('data-work-state')).toBe('complete');
    expect(todayObject.textContent).toContain('1 open');
    expect(todayObject.textContent).toContain('1 meeting');
  });

  it('keeps jobs in their incoming order inside each region', () => {
    const first = job('job-first', 'First job');
    const second = job('job-second', 'Second job');
    const { container } = render(
      <JobsWorkField
        jobs={[first, second]}
        todayStr={today}
        tasksByJob={{
          'job-first': [task('task-first', 'First task', 'open')],
          'job-second': [task('task-second', 'Second task', 'open')],
        }}
        evidenceByJob={{}}
      />
    );

    const names = Array.from(container.querySelectorAll('[data-job-id]')).map((node) => node.textContent);
    expect(names[0]).toContain('First job');
    expect(names[1]).toContain('Second job');
  });
});
