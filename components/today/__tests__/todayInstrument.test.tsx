// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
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

  it('shows the capacity readout and the four shared stats in the unified header slots', () => {
    render(<TodayInstrument {...base} plannedTaskMins={120} readoutMeta="08:00–16:00 workday" />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('available');
    expect(readout.className).toContain('page-header__readout');
    expect(within(readout).getByText('Time left')).toBeTruthy();
    expect(within(readout).getByText('4h left')).toBeTruthy();
    expect(within(readout).getByText('08:00–16:00 workday')).toBeTruthy();
    expect(screen.getByText('Monday, Oct 26')).toBeTruthy();
    expect(screen.getByText('COMMITTED')).toBeTruthy();
    expect(screen.getByText('3h')).toBeTruthy();
    expect(screen.getByText('WORKDAY LEFT')).toBeTruthy();
    expect(screen.getByText('4h')).toBeTruthy();
    expect(screen.getByText('TASK DEMAND')).toBeTruthy();
    expect(screen.getByText('2h')).toBeTruthy();
    expect(screen.getByText('FREE')).toBeTruthy();
    expect(screen.getByText('1h')).toBeTruthy();
    expect(screen.queryByText(/% available/)).toBeNull();
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
  });

  it('shows the shortfall and Over capacity state when overloaded', () => {
    render(<TodayInstrument {...base} remainingWorkMins={300} overloaded />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('over');
    expect(within(readout).getByText('Over capacity')).toBeTruthy();
    expect(within(readout).getByText('1h short')).toBeTruthy();
    expect(readout.querySelector('strong')?.textContent).toBe('1h short');
    expect(screen.queryByText(/% available/)).toBeNull();
  });

  it('shows Day clear when no remaining work is planned', () => {
    render(<TodayInstrument {...base} remainingWorkMins={0} />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('clear');
    expect(within(readout).getByText('Day clear')).toBeTruthy();
    expect(within(readout).getByText('Clear')).toBeTruthy();
  });

  it('shows Outside hours when this is not a work day', () => {
    render(<TodayInstrument {...base} isWorkDay={false} />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('outside');
    expect(within(readout).getByText('Outside hours')).toBeTruthy();
    expect(readout.querySelectorAll('strong').length).toBe(1);
    expect(readout.querySelector('strong')?.textContent).toBe('Day off');
    expect(within(readout).queryByText('Time left')).toBeNull();
  });

  it('keeps mixed hour/minute labels compact while retaining the full accessible label', () => {
    render(<TodayInstrument {...base} minutesLeftToday={90} remainingWorkMins={60} />);
    const readout = screen.getByTestId('today-capacity-gauge');
    expect(readout.querySelector('strong')?.textContent).toBe('1h 30m left');
    expect(readout.getAttribute('aria-label')).toBe('Open the day dial');
  });

  it('puts the date picker in the shared command row and secondary controls beneath the card', () => {
    const { container } = render(
      <TodayInstrument
        {...base}
        datePickerControl={<button type="button">Choose Today date</button>}
        secondary={<div data-testid="instrument-secondary">Close the day · More</div>}
      />
    );
    const instrument = screen.getByTestId('today-instrument');
    const card = instrument.querySelector('.page-header.today-hero');
    const command = card?.querySelector('.page-header__command');
    const dateButton = screen.getByRole('button', { name: 'Choose Today date' });
    const secondary = screen.getByTestId('instrument-secondary');

    expect(card).toBeTruthy();
    expect(command?.textContent).toContain('DAY PLAN');
    expect(command?.contains(dateButton)).toBe(true);
    expect(secondary.parentElement?.className).toContain('ins-today-instrument__secondary');
    expect(card?.contains(secondary)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Reality check' })).toBeNull();
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
    expect(screen.queryByText('How the day unfolds')).toBeNull();
  });

  it('uses a selected-day identity while keeping capacity hidden', () => {
    const { container } = render(<TodayInstrument {...base} selectedDateView />);
    expect(screen.getByRole('heading', { name: 'Selected day' })).toBeTruthy();
    expect(container.querySelector('[data-testid="today-capacity-gauge"]')?.hasAttribute('hidden')).toBe(true);
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
  });
});
