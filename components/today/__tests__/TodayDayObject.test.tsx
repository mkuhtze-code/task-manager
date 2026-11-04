// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { Task } from '@/lib/taskTypes';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import { TodayTaskRows } from '@/components/today/TodayTaskRows';
import { TodayDayObject } from '@/components/today/TodayDayObject';

vi.mock('@/components/today/TodayTaskRows', () => ({
  TodayTaskRows: ({ rows, onToggleExpand, renderInlineActions }: any) => (
    <div>
      {rows.map((row: any) => (
        <div key={row.task.id}>
          <button type="button" onClick={() => onToggleExpand(row.task.id)}>{row.task.text}</button>
          {renderInlineActions?.(row.task.id)}
        </div>
      ))}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({ matches: false })),
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});

function renderToday(commitments: DayObjectCommitment[] = [], anyActive = false, intendedTime: string | null = '10:00') {
  const task: Task = {
    id: 'task-1',
    text: 'Email follow-up',
    status: 'pending',
    source: 'planned',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    order_index: 0,
    created_at: '2026-11-04T00:00:00.000Z',
    due_date: null,
    surface_date: null,
    intended_time: intendedTime,
    location_text: 'Office',
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: 'job-1',
    original_input: null,
    time_role: 'act',
  };
  const row = {
    task,
    index: 0,
    remainingForThis: 30,
    liveLogged: 0,
    overCap: false,
    sequentialFit: 'in' as const,
    dueLabel: null,
    fitLabel: null,
    fitReason: null,
    anyActive,
    subs: [],
    learnedHint: null,
    learnedPlanMins: null,
    jobLabel: 'Project',
    expanded: false,
    isLocated: false,
    locatedIdx: -1,
  };
  const onCarry = vi.fn();
  const onDismissMetadata = vi.fn();
  const rowProps = {
    rows: [row],
    geoAware: false,
    driveFromBaseMins: 0,
    originLabel: 'Home',
    returnLabel: null,
    locatedInOrder: [],
    orderedIds: [task.id],
    sortMode: 'capacity_first',
    rowElsRef: { current: {} as Record<string, HTMLDivElement | null> },
    dragRowStyle: () => ({}),
    handleDragHandlePointerDown: vi.fn(),
    handleDragHandlePointerMove: vi.fn(),
    handleDragHandlePointerUp: vi.fn(),
    onToggleExpand: vi.fn(),
    onOpenDetails: vi.fn(),
    onComplete: vi.fn(),
    onStart: vi.fn(),
    onStop: vi.fn(),
    onToggleSubtaskDone: vi.fn(),
    onSaveInfo: vi.fn(),
  } as ComponentProps<typeof TodayTaskRows>;

  const rendered = render(
    <TodayDayObject
      taskLoadError={null}
      openCount={1}
      isDesktop={false}
      rowProps={rowProps}
      commitments={commitments}
      onCarry={onCarry}
      onDismissMetadata={onDismissMetadata}
    />
  );

  return { onCarry, onDismissMetadata, container: rendered.container };
}

describe('Today compact item-action surface', () => {
  it('does not retain the legacy task-list/work-field wrapper', () => {
    const { container } = renderToday();
    const dayObject = container.querySelector('.today-day-object');
    expect(dayObject).not.toBeNull();
    expect(dayObject?.classList.contains('task-list')).toBe(false);
    expect(dayObject?.classList.contains('today-day-work-field')).toBe(false);
    expect(container.querySelector('.today-day-work-field')).toBeNull();
  });

  it('keeps untimed work in Needs placement until the engine supplies a placement', () => {
    renderToday([], false, null);
    const task = screen.getByRole('button', { name: 'Email follow-up' });
    expect(task.closest('[aria-label="Needs placement"]')).not.toBeNull();
  });

  it('opens inline with the selected item while the full day remains present', () => {
    renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));

    const dock = screen.getByLabelText('Actions for Email follow-up');
    expect(dock.closest('.today-day-object__segment')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Your day' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Morning' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Done/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Start/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Carry/ })).toBeTruthy();
  });

  it('communicates segment load with a visible band and a non-thin load track', () => {
    renderToday([], false, null);
    const unplaced = screen.getByRole('region', { name: 'Needs placement' });
    expect(unplaced.getAttribute('data-load-band')).toMatch(/^(low|medium|high|open)$/);
    const loadTrack = unplaced.querySelector('.today-day-object__load-track');
    expect(loadTrack).not.toBeNull();
    expect(loadTrack?.querySelector('span')?.getAttribute('style')).toContain('width:');
    expect(unplaced.querySelector('.today-day-object__segment-head')).not.toBeNull();
  });

  it('renders open time capacity separately from work with no engine placement', () => {
    renderToday([], false, null);
    const overnight = screen.getByRole('region', { name: 'Overnight' });
    expect(overnight.getAttribute('data-load-band')).toBe('empty');
    expect(overnight.querySelector('.today-day-object__empty')?.textContent).toBe('Open capacity');
    const unplaced = screen.getByRole('region', { name: 'Needs placement' });
    expect(unplaced.querySelector('.today-day-object__disposition-note')?.textContent).toBe('No reliable time placement yet');
    expect(unplaced.getAttribute('data-load-band')).toBe('high');
  });

  it('keeps engine dispositions as peer segments within the single day-object', () => {
    renderToday([], false, null);
    const dayObject = document.querySelector('.today-day-object');
    const unplaced = screen.getByRole('region', { name: 'Needs placement' });
    expect(dayObject?.contains(unplaced)).toBe(true);
    expect(unplaced.classList.contains('today-day-object__segment')).toBe(true);
    expect(unplaced.nextElementSibling?.classList.contains('today-day-object__segment')).toBe(false);
    expect(Array.from(dayObject?.querySelectorAll('.today-day-object__segment') ?? []).map((segment) => segment.getAttribute('data-segment-id'))).toEqual([
      'overnight', 'morning', 'midday', 'afternoon', 'evening', 'unplaced',
    ]);
    expect(document.querySelector('.today-day-work-field')).toBeNull();
    expect(document.querySelector('.today-task-list')).toBeNull();
  });

  it('keeps Start disabled when another task owns the active timer', () => {
    renderToday([], true);
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    expect(screen.getByRole('button', { name: /Start/ }).hasAttribute('disabled')).toBe(true);
  });

  it('focuses one segment while keeping the rest of the day present and subordinate', () => {
    renderToday();
    const morningButton = screen.getByRole('button', { name: /Morning/ });
    fireEvent.click(morningButton);

    expect(morningButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: 'Morning' }).classList.contains('is-focused')).toBe(true);
    expect(screen.getByRole('region', { name: 'Evening' }).classList.contains('is-subordinate')).toBe(true);
    expect(screen.getByRole('region', { name: 'Evening' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Show full day/ }));
    expect(morningButton.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('region', { name: 'Evening' }).classList.contains('is-subordinate')).toBe(false);
  });

  it('carries the task with one action and returns to the day', () => {
    const { onCarry } = renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Carry/ }));

    expect(onCarry).toHaveBeenCalledWith('task-1');
    expect(screen.queryByLabelText('Actions for Email follow-up')).toBeNull();
    expect(screen.getByRole('region', { name: 'Morning' })).toBeTruthy();
  });

  it('places fixed and all-day commitments inside the same day object', () => {
    renderToday([
      { id: 'meeting-1', title: 'Project review', start_at: '2026-11-04T10:30:00', end_at: '2026-11-04T11:15:00', all_day: false, href: '/meetings/meeting-1', kind: 'meeting' },
      { id: 'holiday-1', title: 'Public holiday', start_at: '2026-11-04T00:00:00', end_at: '2026-11-04T23:59:00', all_day: true, href: '/calendar/holiday', kind: 'calendar' },
    ]);

    const meeting = screen.getByRole('link', { name: /Project review/ });
    expect(meeting.getAttribute('href')).toBe('/meetings/meeting-1');
    expect(meeting.closest('.today-day-object__segment')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Public holiday' }).getAttribute('href')).toBe('/calendar/holiday');
    expect(screen.getByRole('region', { name: 'Morning' }).getAttribute('data-load-mins')).toBe('75');
  });

  it('dismisses incorrect time, location, and job metadata with one action each', () => {
    const { onDismissMetadata } = renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Clear incorrect time/ }));
    expect(onDismissMetadata).toHaveBeenLastCalledWith('task-1', 'time');

    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Clear location/ }));
    expect(onDismissMetadata).toHaveBeenLastCalledWith('task-1', 'location');

    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Clear job/ }));
    expect(onDismissMetadata).toHaveBeenLastCalledWith('task-1', 'job');
    expect(screen.getByRole('region', { name: 'Morning' })).toBeTruthy();
  });
});
