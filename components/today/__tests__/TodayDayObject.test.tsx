// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { Task } from '@/lib/taskTypes';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import { TodayFigureMarks } from '@/components/today/TodayFigureMarks';
import type { TodayDayObject } from '@/components/today/TodayDayObject';
import { TodayDayObject } from '@/components/today/TodayDayObject';

vi.mock('@/components/today/TodayFigureMarks', () => ({
  TodayFigureMarks: ({ rows, onToggleExpand, renderInlineActions }: any) => (
    <div className="today-day-object__task-marks">
      {rows.map((row: any) => (
        <div className="today-day-object__task-mark" key={row.task.id}>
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

function renderToday(commitments: DayObjectCommitment[] = [], anyActive = false, intendedTime: string | null = '10:00', taskStatus: Task['status'] = 'pending', onCapture?: () => void) {
  const task: Task = {
    id: 'task-1',
    text: 'Email follow-up',
    status: taskStatus,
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
  const onComplete = vi.fn();
  const onStart = vi.fn();
  const onStop = vi.fn();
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
    onComplete,
    onStart,
    onStop,
    onToggleSubtaskDone: vi.fn(),
    onSaveInfo: vi.fn(),
  } as unknown as ComponentProps<typeof TodayDayObject>['rowProps'];

  const rendered = render(
    <TodayDayObject
      taskLoadError={null}
      openCount={1}
      isDesktop={false}
      rowProps={rowProps}
      commitments={commitments}
      {...(onCapture ? { onCapture } : {})}
      onCarry={onCarry}
      onDismissMetadata={onDismissMetadata}
    />
  );

  return { onCarry, onDismissMetadata, onComplete, onStart, onStop, container: rendered.container };
}

describe('Today continuous day figure', () => {
  it('renders one shared day body rather than expandable time-section cards or a task list', () => {
    const { container } = renderToday();
    const figure = screen.getByRole('group', { name: 'One continuous day figure' });
    expect(figure).toBeTruthy();
    expect(container.querySelector('.today-day-object__timeline')).not.toBeNull();
    expect(container.querySelectorAll('.today-day-object__segment-head')).toHaveLength(0);
    expect(container.querySelectorAll('.today-day-object__load-track')).toHaveLength(0);
    expect(container.querySelector('.task-list, .today-day-work-field, .today-task-list')).toBeNull();
    expect(container.querySelectorAll('.today-day-object__segment')).toHaveLength(5);
  });

  it('shows load as physical mass and a strong current-moment cut', () => {
    const { container } = renderToday();
    const morning = container.querySelector('[data-segment-id="morning"]');
    expect(morning).not.toBeNull();
    expect(morning?.querySelector('.today-day-object__mass')).not.toBeNull();
    expect(morning?.getAttribute('style')).toContain('--day-mass-height: 86%');
    expect(morning?.getAttribute('data-load-band')).toBe('high');
    expect(morning?.querySelector('.today-day-object__mass')?.getAttribute('data-load-band')).toBe('high');
    expect(container.querySelector('[data-segment-id="evening"]')?.getAttribute('style')).toContain('--day-mass-height: 0%');
    expect(container.querySelector('.today-day-object__now')).not.toBeNull();
    expect(container.querySelector('.today-day-object__timeline')?.getAttribute('data-now-minute')).toMatch(/^\d+$/);
  });

  it('keeps untimed work in the integrated disposition band until the engine supplies placement', () => {
    const { container } = renderToday([], false, null);
    const unplaced = container.querySelector('[data-segment-id="unplaced"]');
    expect(unplaced).not.toBeNull();
    expect(unplaced?.closest('.today-day-object__overflow')).not.toBeNull();
    expect(unplaced?.querySelector('.today-day-object__disposition-body')?.textContent).toContain('No reliable time placement yet');
    expect(container.querySelectorAll('.today-day-object__overflow-regions .today-day-object__segment')).toHaveLength(1);
  });

  it('opens selected-item actions inline without replacing the day figure', () => {
    renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    expect(screen.getByLabelText('Actions for Email follow-up').closest('.today-day-object__segment')).not.toBeNull();
    expect(screen.getByRole('group', { name: 'One continuous day figure' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Morning' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Done/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Start/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Carry/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Details/ })).toBeTruthy();
  });

  it('keeps Start disabled when another task owns the active timer', () => {
    renderToday([], true);
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    expect(screen.getByRole('button', { name: /Start/ }).hasAttribute('disabled')).toBe(true);
  });

  it('places Capture after the day figure and invokes the existing capture action', () => {
    const onCapture = vi.fn();
    renderToday([], false, '10:00', 'pending', onCapture);
    const capture = screen.getByTestId('today-capture-primary');
    expect(capture.textContent).toContain('Capture');
    fireEvent.click(capture);
    expect(onCapture).toHaveBeenCalledTimes(1);
  });

  it('uses the period rail to orient and focus the shared day figure', () => {
    renderToday();
    const midday = screen.getByRole('button', { name: 'Jump to Midday' });
    expect(midday.textContent).toContain('0 items');
    fireEvent.click(midday);
    expect(midday.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('group', { name: 'Midday' }).classList.contains('is-focused')).toBe(true);
    expect(screen.getByRole('group', { name: 'Morning' })).toBeTruthy();
    fireEvent.click(midday);
    expect(midday.getAttribute('aria-pressed')).toBe('false');
  });

  it('focuses a region without hiding the rest of the day and supports return', () => {
    renderToday();
    const morningFocus = screen.getByRole('button', { name: 'Focus Morning' });
    fireEvent.click(morningFocus);
    expect(morningFocus.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('group', { name: 'Morning' }).classList.contains('is-focused')).toBe(true);
    expect(screen.getByRole('group', { name: 'Evening' }).classList.contains('is-subordinate')).toBe(true);
    expect(screen.getByRole('group', { name: 'Evening' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Show full day/ }));
    expect(screen.getByRole('button', { name: 'Focus Morning' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('group', { name: 'Evening' }).classList.contains('is-subordinate')).toBe(false);
  });

  it('uses Escape as a consistent return from focused regions and item actions', () => {
    renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Focus Morning' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Focus Morning' }).getAttribute('aria-pressed')).toBe('false');
    const taskButton = screen.getByRole('button', { name: 'Email follow-up' });
    taskButton.focus();
    fireEvent.click(taskButton);
    expect(screen.getByLabelText('Actions for Email follow-up')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByLabelText('Actions for Email follow-up')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Email follow-up' }));
    expect(screen.getByRole('group', { name: 'One continuous day figure' })).toBeTruthy();
  });

  it('carries the task with one action and returns to the day', () => {
    const { onCarry } = renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Carry/ }));
    expect(onCarry).toHaveBeenCalledWith('task-1');
    expect(screen.queryByLabelText('Actions for Email follow-up')).toBeNull();
    expect(screen.getByRole('group', { name: 'One continuous day figure' })).toBeTruthy();
  });

  it('preserves complete and start/stop action semantics', () => {
    const { onComplete, onStart } = renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Done/ }));
    expect(onComplete).toHaveBeenCalledWith('task-1');

    fireEvent.click(screen.getByRole('button', { name: 'Email follow-up' }));
    fireEvent.click(screen.getByRole('button', { name: /Start/ }));
    expect(onStart).toHaveBeenCalledWith('task-1');

    const active = renderToday([], false, '10:00', 'active');
    const marks = screen.getAllByRole('button', { name: 'Email follow-up' });
    fireEvent.click(marks[marks.length - 1]);
    expect(screen.getByRole('button', { name: /Stop/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Stop/ }));
    expect(active.onStop).toHaveBeenCalledWith('task-1');
  });


  it('places fixed commitments as hard blocks inside the shared figure', () => {
    const { container } = renderToday([
      { id: 'meeting-1', title: 'Project review', start_at: '2026-11-04T10:30:00', end_at: '2026-11-04T11:15:00', all_day: false, href: '/meetings/meeting-1', kind: 'meeting' },
      { id: 'holiday-1', title: 'Public holiday', start_at: '2026-11-04T00:00:00', end_at: '2026-11-04T23:59:00', all_day: true, href: '/calendar/holiday', kind: 'calendar' },
    ]);
    const figure = container.querySelector('.today-day-object__figure');
    const meeting = screen.getByRole('link', { name: /Project review/ });
    expect(meeting.getAttribute('href')).toBe('/meetings/meeting-1');
    expect(meeting.classList.contains('today-day-object__commitment')).toBe(true);
    expect(meeting.closest('.today-day-object__timeline')).not.toBeNull();
    const morning = meeting.closest('[data-segment-id="morning"]');
    expect(morning?.querySelector('.today-day-object__task-marks .today-day-object__task-mark')).not.toBeNull();
    expect(morning?.querySelector('.today-day-object__mass')?.getAttribute('data-load-band')).toBe('high');
    expect(screen.getByRole('link', { name: 'Public holiday' }).getAttribute('href')).toBe('/calendar/holiday');
    expect(figure?.querySelectorAll('.today-day-object__commitment')).toHaveLength(1);
  });

  it('clears incorrect time, location, and job metadata through selected-item actions', () => {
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
    expect(screen.getByRole('group', { name: 'One continuous day figure' })).toBeTruthy();
  });
});
