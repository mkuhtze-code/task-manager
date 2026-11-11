// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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
  };

  it('shows remaining time as the only available-capacity message', () => {
    render(<TodayInstrument {...base} />);
    const readout = screen.getByLabelText('Capacity');

    expect(readout.getAttribute('data-capacity-state')).toBe('available');
    expect(screen.getByText('About 4h left')).toBeTruthy();
    expect(readout.querySelector('small')).toBeNull();
    expect(screen.queryByText(/% available/)).toBeNull();
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
  });

  it('shows the shortfall as primary and Over capacity as secondary', () => {
    render(<TodayInstrument {...base} remainingWorkMins={300} overloaded />);
    const readout = screen.getByLabelText('Capacity');

    expect(readout.getAttribute('data-capacity-state')).toBe('over');
    expect(screen.getByText('About 1h short')).toBeTruthy();
    expect(screen.getByText('Over capacity')).toBeTruthy();
    expect(readout.querySelector('strong')?.textContent).toBe('About 1h short');
    expect(readout.querySelector('small')?.textContent).toBe('Over capacity');
    expect(screen.queryByText(/% available/)).toBeNull();
  });

  it('shows Day clear when no remaining work is planned', () => {
    render(<TodayInstrument {...base} remainingWorkMins={0} />);
    const readout = screen.getByLabelText('Capacity');

    expect(readout.getAttribute('data-capacity-state')).toBe('clear');
    expect(screen.getByText('Day clear')).toBeTruthy();
    expect(readout.querySelector('small')).toBeNull();
  });

  it('shows Outside work hours when this is not a work day', () => {
    render(<TodayInstrument {...base} isWorkDay={false} />);
    const readout = screen.getByLabelText('Capacity');

    expect(readout.getAttribute('data-capacity-state')).toBe('outside');
    expect(screen.getByText('Outside work hours')).toBeTruthy();
    expect(readout.querySelector('small')).toBeNull();
  });

  it('does not render a second commitment-period grid in the compact Today context', () => {
    render(
      <TodayInstrument
        {...base}
        datePickerControl={<button type="button">Choose Today date</button>}
      />
    );

    expect(screen.getByTestId('today-instrument')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose Today date' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reality check' })).toBeNull();
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
    expect(screen.queryByText('How the day unfolds')).toBeNull();
    expect(screen.queryByRole('link', { name: /Design review/ })).toBeNull();
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
  });

  it('keeps selected-date capacity hidden', () => {
    const { container } = render(<TodayInstrument {...base} selectedDateView />);
    expect(
      container.querySelector('.ins-today-instrument__capacity-readout')?.hasAttribute('hidden')
    ).toBe(true);
    expect(screen.queryByText('About 4h left')).toBeNull();
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
  });
});
