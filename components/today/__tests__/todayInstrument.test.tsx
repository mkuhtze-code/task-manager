// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayInstrument } from '@/components/today/TodayInstrument';

afterEach(() => cleanup());

describe('TodayInstrument live compact context', () => {
  const base = {
    weekdayLabel: 'Monday',
    dateOnlyLabel: 'Oct 26',
    isWorkDay: true,
    minutesLeftToday: 240,
    remainingWorkMins: 180,
    overloaded: false,
    onCapture: vi.fn(),
  };

  it('shows remaining time and planned load in the compact identity', () => {
    render(<TodayInstrument {...base} />);
    expect(screen.getByText('About 4h left')).toBeTruthy();
    expect(screen.getByText('3h planned')).toBeTruthy();
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
  });

  it('shows the short state when planned work exceeds remaining capacity', () => {
    render(<TodayInstrument {...base} remainingWorkMins={300} overloaded />);
    expect(screen.getByText('About 1h short')).toBeTruthy();
    expect(screen.getByText('5h planned')).toBeTruthy();
  });

  it('does not render a second commitment-period grid in the compact Today context', () => {
    render(
      <TodayInstrument
        {...base}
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
        datePickerControl={<button type="button">Choose Today date</button>}
        secondary={<button type="button">Reality check</button>}
      />
    );

    expect(screen.getByTestId('today-instrument')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose Today date' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reality check' })).toBeTruthy();
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
    expect(screen.queryByText('How the day unfolds')).toBeNull();
    expect(screen.queryByRole('link', { name: /Design review/ })).toBeNull();
  });

  it('keeps selected-date identity compact and hides live Today capacity', () => {
    const { container } = render(<TodayInstrument {...base} selectedDateView />);
    expect(screen.getByRole('heading', { name: 'Selected day' })).toBeTruthy();
    expect(container.querySelector('.ins-today-instrument__capacity-gauge')?.hasAttribute('hidden')).toBe(true);
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
  });

  it('keeps the capture action direct and tappable', () => {
    const onCapture = vi.fn();
    render(<TodayInstrument {...base} onCapture={onCapture} compactDayObject={false} />);
    fireEvent.click(screen.getByTestId('today-capture-primary'));
    expect(onCapture).toHaveBeenCalledTimes(1);
  });
});
