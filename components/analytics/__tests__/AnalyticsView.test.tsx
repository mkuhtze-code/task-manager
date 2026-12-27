// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalyticsView, { type AnalyticsViewProps } from '@/components/analytics/AnalyticsView';
import type { AnalyticsTask } from '@/lib/analytics/computeAnalytics';
import type { GeneratePatternsResult } from '@/lib/patterns/generatePatterns';

afterEach(cleanup);

const NOW = '2026-12-26T12:00:00.000Z';
const EMPTY_PATTERNS: GeneratePatternsResult = { patterns: [], archive: [], waiting: [] };

function baseProps(overrides: Partial<AnalyticsViewProps> = {}): AnalyticsViewProps {
  return {
    loading: false,
    error: null,
    onRetry: vi.fn(),
    doneTasks: [],
    openTasks: [],
    meetings: [],
    jobs: [],
    predictions: [],
    now: NOW,
    timeZone: 'UTC',
    patternsResult: EMPTY_PATTERNS,
    busyKey: null,
    actionError: null,
    onApply: vi.fn(),
    onDismiss: vi.fn(),
    onUndo: vi.fn(),
    ...overrides,
  };
}

describe('AnalyticsView', () => {
  it('renders an empty account with real zeroes and no placeholder charts', () => {
    const { container } = render(<AnalyticsView {...baseProps()} />);

    expect(screen.getByRole('heading', { name: 'Work completed' })).toBeTruthy();
    expect(container.textContent).toContain('Based on 0 finished tasks, 0 open tasks and 0 meetings');
    expect(container.textContent).toContain('No finished tasks in the last 30 days.');
    expect(container.textContent).toContain('No finished tasks in this range had a planned day.');
    expect(container.textContent).toContain('No open tasks.');
    expect(container.textContent).toContain('No meetings in the last 30 days.');
    expect(container.textContent).toContain('No repeating lessons right now.');

    // No trend, weekday or meeting charts are drawn from zero data.
    expect(container.querySelectorAll('.an-vchart-wrap, .an-hchart').length).toBe(0);
    expect(container.querySelectorAll('.an-split').length).toBe(0);
    expect(container.textContent).not.toMatch(/placeholder|coming soon|no data yet/i);
    expect(container.querySelector('.an-drill')).toBeNull();
  });

  it('renders a small account with real numbers, no trend chart, and working drilldown', () => {
    const doneTasks: AnalyticsTask[] = [
      {
        id: 's1',
        text: 'Site visit at Matakana',
        status: 'done',
        source: 'planned',
        estimate_mins: 45,
        actual_mins: null,
        logged_mins: null,
        created_at: '2026-12-24T06:00:00.000Z',
        completed_at: '2026-12-24T09:00:00.000Z',
        surface_date: '2026-12-24',
        due_date: null,
        location_text: 'Matakana',
        job_id: null,
      },
      {
        id: 's2',
        text: 'Reply to builder',
        status: 'done',
        source: 'came_up',
        estimate_mins: 30,
        actual_mins: null,
        logged_mins: null,
        created_at: '2026-12-23T08:00:00.000Z',
        completed_at: '2026-12-24T10:30:00.000Z',
        surface_date: null,
        due_date: null,
        location_text: null,
        job_id: null,
      },
    ];
    const openTasks: AnalyticsTask[] = [
      {
        id: 'so1',
        text: 'Order ridge caps',
        status: 'pending',
        created_at: '2026-12-25T08:00:00.000Z',
        completed_at: null,
        due_date: '2026-12-28',
        surface_date: null,
        estimate_mins: 15,
      },
    ];
    const { container } = render(
      <AnalyticsView
        {...baseProps({ doneTasks, openTasks, meetings: [], jobs: [], predictions: [] })}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Show 2 finished tasks in the last 30 days' })
    ).toBeTruthy();
    expect(container.textContent).toContain(
      '2 tasks finished in the last 30 days (0.5 a week). This month so far: 2, last month had 0.'
    );
    expect(container.textContent).toContain('All 1 planned task finished on time or early (100% on time). 1 had no planned day.');
    expect(container.textContent).toContain('You finish 50% of tasks by 10am');
    expect(container.textContent).toContain('1 open task: none overdue, none stuck');
    expect(container.textContent).not.toContain('1 open tasks');
    expect(container.textContent).toContain('No meetings in the last 30 days.');

    // Two tasks in one week: no trend chart is drawn.
    expect(container.querySelectorAll('.an-vchart-wrap, .an-hchart').length).toBe(0);
    // The on-time split is shown because there is one real planned task.
    expect(container.querySelectorAll('.an-split').length).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Show 2 finished tasks in the last 30 days' }));
    const region = screen.getByRole('region', { name: /Tasks: Finished tasks/ });
    expect(region.textContent).toContain('Site visit at Matakana');
    expect(region.textContent).toContain('Reply to builder');
    expect(region.textContent).toContain('planned 45m · no timer');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(container.querySelector('.an-drill')).toBeNull();
  });

  it('changes the time range and breakdown dimension from real controls', () => {
    const doneTasks: AnalyticsTask[] = [
      {
        id: 's1',
        text: 'Site visit at Matakana',
        status: 'done',
        source: 'planned',
        estimate_mins: 45,
        created_at: '2026-09-01T06:00:00.000Z',
        completed_at: '2026-09-01T09:00:00.000Z',
        surface_date: '2026-09-01',
        location_text: 'Matakana',
        job_id: null,
      },
    ];
    const { container } = render(<AnalyticsView {...baseProps({ doneTasks })} />);

    // Default 30 days does not include 1 September.
    expect(container.textContent).toContain('No finished tasks in the last 30 days.');

    fireEvent.click(screen.getByRole('button', { name: '12 months' }));
    expect(screen.getByRole('button', { name: '12 months' }).getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('1 task finished in the last 12 months');
    expect(container.textContent).toContain('site visit');

    fireEvent.click(screen.getByRole('button', { name: 'Place' }));
    expect(screen.getByRole('button', { name: 'Place' }).getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Most planned time is at Matakana');
  });
});
