// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MonthGrid, type CalendarRow } from '@/components/calendar/CalendarViews';
import type { CalendarLensItem } from '@/lib/calendar/lens';
import { LONG_PRESS_MS } from '@/lib/gestures/swipe';

const JOB_ID = '11111111-1111-4111-8111-111111111111';

function lensItem(overrides: Partial<CalendarLensItem> = {}): CalendarLensItem {
  return {
    key: '2026-12-20:task-1',
    recordId: 'task-1',
    origin: 'dokkit',
    layer: 'tasks',
    kind: 'marker',
    title: 'Order tiles',
    startAt: new Date(2026, 11, 20, 9, 0),
    endAt: new Date(2026, 11, 20, 9, 0),
    allDay: false,
    readOnly: false,
    href: '/today',
    location: null,
    status: 'confirmed',
    description: null,
    minutes: 0,
    durationMins: 0,
    estimateMins: null,
    ...overrides,
  };
}

function rowsFor(item: CalendarLensItem): CalendarRow[] {
  return [
    {
      day: {
        date: new Date(2026, 11, 20),
        key: '2026-12-20',
        inMonth: true,
        isToday: false,
      },
      items: [item],
      blockedMins: 0,
    },
  ];
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('MonthGrid chip long press', () => {
  it('opens the same long-press action and keeps a normal tap as select', () => {
    const item = lensItem();
    const onSelect = vi.fn();
    const onLongPress = vi.fn();
    render(
      <MonthGrid
        rows={rowsFor(item)}
        selectedKey={null}
        visible={new Set(['tasks', 'jobs', 'meetings', 'external'])}
        onSelect={onSelect}
        onLongPress={onLongPress}
        onOpenDay={vi.fn()}
      />
    );
    const chip = document.querySelector('.calendar-month__chip') as HTMLButtonElement;

    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledWith(item);
    expect(onLongPress).not.toHaveBeenCalled();

    vi.useFakeTimers();
    fireEvent.pointerDown(chip, { button: 0, pointerId: 1, clientX: 12, clientY: 12 });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS);
    });
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress).toHaveBeenCalledWith(item);

    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('suppresses the long press when the pointer moves past the threshold', () => {
    const item = lensItem({ kind: 'band', layer: 'jobs', recordId: JOB_ID, title: 'Riverside roof' });
    const onLongPress = vi.fn();
    vi.useFakeTimers();
    render(
      <MonthGrid
        rows={rowsFor(item)}
        selectedKey={null}
        visible={new Set(['jobs'])}
        onSelect={vi.fn()}
        onLongPress={onLongPress}
        onOpenDay={vi.fn()}
      />
    );
    const chip = document.querySelector('.calendar-month__chip') as HTMLButtonElement;

    fireEvent.pointerDown(chip, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(chip, { pointerId: 1, clientX: 30, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS);
    });
    expect(onLongPress).not.toHaveBeenCalled();
  });
});
