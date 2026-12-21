// @vitest-environment happy-dom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';
import type { Task } from '@/lib/taskTypes';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';

afterEach(() => cleanup());

function task(): Task {
  return {
    id: 't1',
    user_id: 'u1',
    text: 'Order oak skirting',
    status: 'pending',
    source: 'planned',
    estimate_mins: 15,
    logged_mins: 0,
    started_at: null,
    due_today: true,
    due_date: null,
    surface_date: null,
    intended_time: null,
    order_index: 0,
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    info: '',
    time_role: null,
    trigger_condition: null,
    depends_on_task_id: null,
    depends_on_ready: false,
  } as unknown as Task;
}

function row(): TodayTaskRowModel {
  return {
    task: task(),
    index: 0,
    remainingForThis: 15,
    liveLogged: 0,
    overCap: false,
    sequentialFit: 'in',
    dueLabel: null,
    fitLabel: 'Fits',
    fitReason: null,
    anyActive: false,
    subs: [],
    learnedHint: null,
    learnedPlanMins: 18,
    jobLabel: null,
    expanded: false,
    isLocated: false,
    locatedIdx: -1,
  };
}

describe('Today row duration', () => {
  it('shows the entered remaining estimate in the row and action sheet, not the adjusted plan', () => {
    const item = task();
    const liveDayPlan = {
      byId: {
        t1: {
          id: 't1',
          estimatedRemainingMins: 18,
          durationKnown: true,
          fit: 'possible',
          fitLabel: 'Fits',
          reason: 'Fits well',
          duplicateOfIds: [],
          projectedStartMs: null,
          inWindow: true,
        },
      },
      sequence: { carryIds: [] },
      fitsIds: ['t1'],
      overflowIds: [],
      plannedTaskMins: 18,
      remainingWorkMins: 18,
    } as unknown as LiveDayPlan;
    const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
    rowElsRef.current = {};
    const { container } = render(
      <TodayPeriodBoard
        taskLoadError={null}
        isDesktop={false}
        rowProps={{
          rows: [row()],
          onToggleExpand: vi.fn(),
          sortMode: 'manual',
          orderedIds: ['t1'],
          rowElsRef,
          dragRowStyle: () => ({}),
          handleDragHandlePointerDown: vi.fn(),
          handleDragHandlePointerMove: vi.fn(),
          handleDragHandlePointerUp: vi.fn(),
          driveFromBaseMins: 0,
          baseDriveKnown: false,
          verifiedRouteLegIds: [],
          onComplete: vi.fn(),
          onStart: vi.fn(),
          onStop: vi.fn(),
          onOpenDetails: vi.fn(),
          geoAware: false,
          originLabel: 'Base',
          returnLabel: null,
          locatedInOrder: [item],
          onToggleSubtaskDone: vi.fn(),
          onSaveInfo: vi.fn(),
        }}
        liveDayPlan={liveDayPlan}
        onCarry={vi.fn()}
        onDismissMetadata={vi.fn()}
      />
    );

    expect(container.textContent).toContain('15m');
    expect(container.textContent).not.toContain('18m');

    fireEvent.click(screen.getByRole('button', { name: /Order oak skirting/ }));
    const dialog = screen.getByRole('dialog', { name: /Actions for Order oak skirting/ });
    expect(within(dialog).getByText('15m')).toBeTruthy();
  });

  it('shows 0m, not Duration unknown, when an estimated task has no remaining time', () => {
    const item = task();
    item.text = 'Site visit';
    item.estimate_mins = 90;
    const zeroRemaining = { ...row(), task: item, remainingForThis: 0 };
    const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
    rowElsRef.current = {};
    const { container } = render(
      <TodayPeriodBoard
        taskLoadError={null}
        isDesktop={false}
        rowProps={{
          rows: [zeroRemaining],
          onToggleExpand: vi.fn(),
          sortMode: 'manual',
          orderedIds: ['t1'],
          rowElsRef,
          dragRowStyle: () => ({}),
          handleDragHandlePointerDown: vi.fn(),
          handleDragHandlePointerMove: vi.fn(),
          handleDragHandlePointerUp: vi.fn(),
          driveFromBaseMins: 0,
          baseDriveKnown: false,
          verifiedRouteLegIds: [],
          onComplete: vi.fn(),
          onStart: vi.fn(),
          onStop: vi.fn(),
          onOpenDetails: vi.fn(),
          geoAware: false,
          originLabel: 'Base',
          returnLabel: null,
          locatedInOrder: [item],
          onToggleSubtaskDone: vi.fn(),
          onSaveInfo: vi.fn(),
        }}
        liveDayPlan={{
          byId: {
            t1: {
              id: 't1',
              estimatedRemainingMins: 0,
              durationKnown: true,
              fit: 'possible',
              fitLabel: 'Fits',
              reason: 'Fits well',
              duplicateOfIds: [],
              projectedStartMs: null,
              inWindow: true,
            },
          },
          sequence: { carryIds: [] },
          fitsIds: ['t1'],
          overflowIds: [],
          plannedTaskMins: 0,
          remainingWorkMins: 0,
        } as unknown as LiveDayPlan}
        onCarry={vi.fn()}
        onDismissMetadata={vi.fn()}
      />
    );

    expect(container.textContent).toContain('0m');
    expect(container.textContent).not.toContain('Duration unknown');
    fireEvent.click(screen.getByRole('button', { name: /Site visit/ }));
    const dialog = screen.getByRole('dialog', { name: /Actions for Site visit/ });
    expect(within(dialog).getByText('0m')).toBeTruthy();
  });

  it('shows a clean card with no time placeholders when the task has no estimate', () => {
    const item = task();
    item.text = 'Archtech';
    item.estimate_mins = 0;
    const noTime = { ...row(), task: item, remainingForThis: 0 };
    const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
    rowElsRef.current = {};
    const { container } = render(
      <TodayPeriodBoard
        taskLoadError={null}
        isDesktop={false}
        rowProps={{
          rows: [noTime],
          onToggleExpand: vi.fn(),
          sortMode: 'manual',
          orderedIds: ['t1'],
          rowElsRef,
          dragRowStyle: () => ({}),
          handleDragHandlePointerDown: vi.fn(),
          handleDragHandlePointerMove: vi.fn(),
          handleDragHandlePointerUp: vi.fn(),
          driveFromBaseMins: 0,
          baseDriveKnown: false,
          verifiedRouteLegIds: [],
          onComplete: vi.fn(),
          onStart: vi.fn(),
          onStop: vi.fn(),
          onOpenDetails: vi.fn(),
          geoAware: false,
          originLabel: 'Base',
          returnLabel: null,
          locatedInOrder: [item],
          onToggleSubtaskDone: vi.fn(),
          onSaveInfo: vi.fn(),
        }}
        onCarry={vi.fn()}
        onDismissMetadata={vi.fn()}
      />
    );

    const rowButton = container.querySelector('[data-task-id="t1"] button');
    expect(rowButton?.textContent).toContain('Archtech');
    expect(rowButton?.textContent).not.toMatch(/unknown/i);
    expect(rowButton?.querySelector('small')?.textContent ?? '').toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Archtech/ }));
    const dialog = screen.getByRole('dialog', { name: /Actions for Archtech/ });
    expect(dialog.textContent).not.toMatch(/unknown/i);
    expect(within(dialog).queryByText('MINUTES')).toBeNull();
  });

  it('shows a real estimate once on the card and in the action sheet', () => {
    const item = task();
    item.text = 'Price up glazing';
    item.estimate_mins = 45;
    const timed = { ...row(), task: item, remainingForThis: 45 };
    const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
    rowElsRef.current = {};
    const { container } = render(
      <TodayPeriodBoard
        taskLoadError={null}
        isDesktop={false}
        rowProps={{
          rows: [timed],
          onToggleExpand: vi.fn(),
          sortMode: 'manual',
          orderedIds: ['t1'],
          rowElsRef,
          dragRowStyle: () => ({}),
          handleDragHandlePointerDown: vi.fn(),
          handleDragHandlePointerMove: vi.fn(),
          handleDragHandlePointerUp: vi.fn(),
          driveFromBaseMins: 0,
          baseDriveKnown: false,
          verifiedRouteLegIds: [],
          onComplete: vi.fn(),
          onStart: vi.fn(),
          onStop: vi.fn(),
          onOpenDetails: vi.fn(),
          geoAware: false,
          originLabel: 'Base',
          returnLabel: null,
          locatedInOrder: [item],
          onToggleSubtaskDone: vi.fn(),
          onSaveInfo: vi.fn(),
        }}
        onCarry={vi.fn()}
        onDismissMetadata={vi.fn()}
      />
    );

    const rowButton = container.querySelector('[data-task-id="t1"] button');
    expect(rowButton?.textContent?.match(/45m/g) ?? []).toHaveLength(1);
    expect(container.textContent).not.toMatch(/unknown/i);
    fireEvent.click(screen.getByRole('button', { name: /Price up glazing/ }));
    const dialog = screen.getByRole('dialog', { name: /Actions for Price up glazing/ });
    expect(within(dialog).getByText('MINUTES')).toBeTruthy();
    expect(within(dialog).getByText('45m')).toBeTruthy();
  });

  it('ignores legacy placeholder evidence on the next card', () => {
    const item = task();
    item.text = 'Archtech';
    item.estimate_mins = 0;
    const evidence = {
      rank: 1,
      tier: 'fit_unknown' as const,
      why: ['Estimate unknown', 'Stored estimate 0m'],
      windowLabel: 'Length unknown',
      windowStartMs: null,
      windowEndMs: null,
      unknownEstimate: true,
      unknownTravel: false,
      isNext: true,
      nextAfterLabel: null,
    };
    const nextRow = { ...row(), task: item, remainingForThis: 0, nextEvidence: evidence };
    const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
    rowElsRef.current = {};
    const nextWork = {
      orderedIds: ['t1'],
      rankById: { t1: 1 },
      evidenceById: { t1: evidence },
      nextTaskId: 't1',
      nextAfterTaskIdById: { t1: null },
    } as unknown as NonNullable<Parameters<typeof TodayPeriodBoard>[0]['nextWork']>;
    const { container } = render(
      <TodayPeriodBoard
        taskLoadError={null}
        isDesktop={false}
        nextWork={nextWork}
        rowProps={{
          rows: [nextRow],
          onToggleExpand: vi.fn(),
          sortMode: 'manual',
          orderedIds: ['t1'],
          rowElsRef,
          dragRowStyle: () => ({}),
          handleDragHandlePointerDown: vi.fn(),
          handleDragHandlePointerMove: vi.fn(),
          handleDragHandlePointerUp: vi.fn(),
          driveFromBaseMins: 0,
          baseDriveKnown: false,
          verifiedRouteLegIds: [],
          onComplete: vi.fn(),
          onStart: vi.fn(),
          onStop: vi.fn(),
          onOpenDetails: vi.fn(),
          geoAware: false,
          originLabel: 'Base',
          returnLabel: null,
          locatedInOrder: [item],
          onToggleSubtaskDone: vi.fn(),
          onSaveInfo: vi.fn(),
        }}
        onCarry={vi.fn()}
        onDismissMetadata={vi.fn()}
      />
    );

    const rowButton = container.querySelector('[data-task-id="t1"] button');
    expect(rowButton?.textContent).toContain('Archtech');
    expect(rowButton?.textContent).not.toMatch(/unknown/i);
    expect(rowButton?.textContent).not.toContain('Stored estimate');
  });
});
