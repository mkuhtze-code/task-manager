// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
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
});
