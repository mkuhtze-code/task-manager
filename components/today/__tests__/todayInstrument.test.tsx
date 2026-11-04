// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayInstrument } from '@/components/today/TodayInstrument';

afterEach(() => cleanup());

describe('TodayInstrument capacity copy', () => {
  const base = {
    weekdayLabel: 'Monday',
    dateOnlyLabel: 'Oct 26',
    isWorkDay: true,
    minutesLeftToday: 240,
    remainingWorkMins: 180,
    overloaded: false,
    onCapture: vi.fn(),
  };

  it('shows remaining time when the plan fits', () => {
    render(<TodayInstrument {...base} />);
    expect(screen.getByText('About 4h left')).toBeTruthy();
    expect(screen.getByText('3h planned')).toBeTruthy();
  });

  it('shows a short state and neutral secondary copy when overloaded', () => {
    render(<TodayInstrument {...base} remainingWorkMins={300} overloaded />);
    expect(screen.getByText('About 1h short')).toBeTruthy();
    expect(screen.getByText('Not all of this fits today.')).toBeTruthy();
    expect(screen.queryByText('About 4h left')).toBeNull();
  });

  it('shows fixed commitments as spatial anchors and keeps date navigation available', () => {
    render(
      <TodayInstrument
        {...base}
        workStart="08:00"
        workEnd="16:00"
        commitments={[
          {
            id: 'meeting-1',
            title: 'Design review',
            start_at: '2026-11-03T10:30:00',
            end_at: '2026-11-03T11:15:00',
            all_day: false,
            href: '/meetings/meeting-1',
            kind: 'meeting',
          },
          {
            id: 'calendar-1',
            title: 'Public holiday',
            start_at: '2026-11-03T00:00:00',
            end_at: '2026-11-03T23:59:00',
            all_day: true,
            kind: 'calendar',
          },
        ]}
        datePickerControl={<button type="button">Choose Today date</button>}
      />
    );

    expect(screen.getByTestId('today-day-field')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose Today date' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Design review at 10:30/ }).getAttribute('href')).toBe('/meetings/meeting-1');
    expect(screen.getByRole('group', { name: /2 fixed commitments/ })).toBeTruthy();
  });

  it('makes commitment anchors touch-friendly and shows their occupied span', () => {
    render(
      <TodayInstrument
        {...base}
        workStart="08:00"
        workEnd="16:00"
        commitments={[
          {
            id: 'meeting-1',
            title: 'Design review',
            start_at: '2026-11-03T10:30:00',
            end_at: '2026-11-03T11:15:00',
            all_day: false,
            href: '/meetings/meeting-1',
            kind: 'meeting',
          },
        ]}
      />
    );

    const anchor = screen.getByRole('link', { name: /Design review, 10:30 to 11:15/ });
    expect(anchor.getAttribute('href')).toBe('/meetings/meeting-1');
    expect(anchor.querySelector('.ins-today-instrument__commitment-hit')?.getAttribute('r')).toBe('26');
    expect(document.querySelector('.ins-today-instrument__commitment-span')).toBeTruthy();
    expect(document.querySelectorAll('.ins-today-instrument__hour-tick')).toHaveLength(5);
  });

  it('lets people inspect a time point without changing the day', () => {
    render(
      <TodayInstrument
        {...base}
        workStart="08:00"
        workEnd="16:00"
        commitments={[
          {
            id: 'meeting-1',
            title: 'Design review',
            start_at: '2026-11-03T10:30:00',
            end_at: '2026-11-03T11:15:00',
            all_day: false,
            href: '/meetings/meeting-1',
            kind: 'meeting',
          },
        ]}
      />
    );

    const explorer = screen.getByRole('slider', { name: 'Explore time along the day' });
    fireEvent.focus(explorer);
    expect(screen.getByTestId('today-time-explore-readout')).toBeTruthy();
    const initialValue = Number(explorer.getAttribute('aria-valuenow'));
    fireEvent.keyDown(explorer, { key: 'ArrowRight' });

    expect(Number(explorer.getAttribute('aria-valuenow'))).toBeGreaterThan(initialValue);
    expect(explorer.getAttribute('aria-valuetext')).toContain('Before Design review');
    expect(screen.getByTestId('today-time-explore-readout')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Design review, 10:30 to 11:15/ }).getAttribute('href')).toBe('/meetings/meeting-1');

    fireEvent.keyDown(explorer, { key: 'Escape' });
    expect(screen.queryByTestId('today-time-explore-readout')).toBeNull();
  });

  it('removes the live-now marker when viewing a selected day', () => {
    const { container } = render(<TodayInstrument {...base} selectedDateView />);
    expect(container.querySelector('[data-testid="today-now-marker"]')).toBeNull();
    expect(screen.getByText('Selected day')).toBeTruthy();
  });

  it('keeps the capture action direct and tappable', () => {
    const onCapture = vi.fn();
    render(<TodayInstrument {...base} onCapture={onCapture} />);
    fireEvent.click(screen.getByTestId('today-capture-primary'));
    expect(onCapture).toHaveBeenCalledTimes(1);
  });

  it('uses compact chrome for the day-object composition without duplicating the commitment rail', () => {
    render(
      <TodayInstrument
        {...base}
        compactDayObject
        datePickerControl={<button type="button">Choose Today date</button>}
        secondary={<button type="button">Reality check</button>}
      />
    );
    expect(screen.getByTestId('today-instrument')).toBeTruthy();
    expect(screen.getByTestId('today-capture-primary')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose Today date' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reality check' })).toBeTruthy();
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
    expect(screen.queryByText('How the day unfolds')).toBeNull();
  });
});
