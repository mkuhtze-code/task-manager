// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MonthGrid, WeekGrid, type CalendarRow } from '@/components/calendar/CalendarViews';
import type { CalendarLensItem } from '@/lib/calendar/lens';

afterEach(() => cleanup());

function block(day: number, title = 'Supplier call'): CalendarLensItem {
  return {
    key: `2026-03-0${day}:event-1`,
    recordId: 'event-1',
    origin: 'calendar',
    layer: 'external',
    kind: 'block',
    title,
    startAt: new Date(2026, 2, day, 10, 0),
    endAt: new Date(2026, 2, day, 11, 0),
    allDay: false,
    readOnly: true,
    href: null,
    location: null,
    status: 'confirmed',
    description: null,
    minutes: 60,
    durationMins: 60,
    estimateMins: null,
  };
}

function weekRows(): CalendarRow[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(2026, 2, 2 + index);
    const key = `2026-03-${String(2 + index).padStart(2, '0')}`;
    const items = index === 0 || index === 2 ? [block(2 + index, index === 0 ? 'Supplier call' : 'Site visit')] : [];
    return {
      day: { date, key, inMonth: true, isToday: index === 0 },
      items,
      blockedMins: items.length ? 60 : 0,
    };
  });
}

const visible = new Set(['tasks', 'jobs', 'meetings', 'external'] as const);

describe('CalendarViews phone-first layouts', () => {
  it('draws the week as a seven-day list with honest load and opens a day', () => {
    const onOpenDay = vi.fn();
    render(
      <WeekGrid
        rows={weekRows()}
        workStartMins={8 * 60}
        workEndMins={16 * 60}
        selectedKey={null}
        visible={visible}
        onSelect={vi.fn()}
        onOpenDay={onOpenDay}
        now={new Date(2026, 2, 2, 9, 0)}
      />,
    );

    const days = screen.getAllByRole('listitem');
    expect(days).toHaveLength(7);
    expect(days[0].textContent).toContain('1h booked');
    expect(days[0].textContent).toContain('7h free');
    expect(days[0].textContent).toContain('Supplier call');
    expect(days[1].textContent).toContain('Free');
    expect(days[1].textContent).toContain('Nothing planned.');
    fireEvent.click(days[0]);
    expect(onOpenDay).toHaveBeenCalledWith(expect.objectContaining({ key: '2026-03-02' }));
  });

  it('shows the selected day beside the month and opens a day on a second tap', () => {
    const onSelectDay = vi.fn();
    const onOpenDay = vi.fn();
    render(
      <MonthGrid
        rows={weekRows()}
        selectedKey={null}
        selectedDayKey="2026-03-02"
        visible={visible}
        onSelect={vi.fn()}
        onSelectDay={onSelectDay}
        onOpenDay={onOpenDay}
        onAddDay={vi.fn()}
      />,
    );

    const selectedDay = screen.getByRole('complementary', { name: 'Selected day 2026-03-02' });
    expect(selectedDay.textContent).toContain('Monday 2 Mar');
    expect(selectedDay.textContent).toContain('Supplier call');
    expect(selectedDay.textContent).toContain('1 item');

    fireEvent.click(screen.getByRole('button', { name: 'Open Monday 2 March' }));
    expect(onOpenDay).toHaveBeenCalledWith(expect.objectContaining({ key: '2026-03-02' }));

    fireEvent.click(screen.getByRole('button', { name: 'Select Tuesday 3 March' }));
    expect(onSelectDay).toHaveBeenCalledWith(expect.objectContaining({ key: '2026-03-03' }));
    expect(onOpenDay).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Add to this day' }));
  });

  it('keeps a task capture shortcut on an empty selected day', () => {
    const onAddDay = vi.fn();
    const emptyRows = weekRows().map((row, index) => (index === 0 ? { ...row, items: [], blockedMins: 0 } : row));
    render(
      <MonthGrid
        rows={emptyRows}
        selectedKey={null}
        selectedDayKey="2026-03-02"
        visible={visible}
        onSelect={vi.fn()}
        onSelectDay={vi.fn()}
        onOpenDay={vi.fn()}
        onAddDay={onAddDay}
      />,
    );

    expect(screen.getByRole('complementary', { name: 'Selected day 2026-03-02' }).textContent).toContain(
      'Nothing planned',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to this day' }));
    expect(onAddDay).toHaveBeenCalledWith('2026-03-02');
  });
});
