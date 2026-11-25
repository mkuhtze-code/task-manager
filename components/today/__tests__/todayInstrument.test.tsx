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
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('available');
    expect(screen.getByText('4h left')).toBeTruthy();
    expect(readout.querySelector('small')).toBeNull();
    expect(readout.querySelectorAll('strong').length).toBe(1);
    expect(readout.querySelector('.today-capacity-gauge__kicker')?.textContent).toBe('TIME');
    expect(screen.queryByText(/% available/)).toBeNull();
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
  });

  it('renders a committed arc only when the capacity ratio is available', () => {
    const { container } = render(<TodayInstrument {...base} capacityProgress01={0.5} />);
    const arc = container.querySelector('.today-capacity-gauge__progress');
    expect(arc).toBeTruthy();
    expect(Number(arc?.getAttribute('stroke-dashoffset'))).toBeGreaterThan(0);
    cleanup();
    const idle = render(<TodayInstrument {...base} capacityProgress01={null} />);
    expect(idle.container.querySelector('.today-capacity-gauge__progress')).toBeNull();
    const outsideDay = render(<TodayInstrument {...base} isWorkDay={false} capacityProgress01={0.5} />);
    expect(outsideDay.container.querySelector('.today-capacity-gauge__progress')).toBeNull();
  });

  it('shows the shortfall as primary and Over capacity as secondary', () => {
    render(<TodayInstrument {...base} remainingWorkMins={300} overloaded />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('over');
    expect(readout.getAttribute('aria-label')).toContain('over capacity');
    expect(screen.getByText('1h short')).toBeTruthy();
    expect(readout.querySelector('strong')?.textContent).toBe('1h short');
    expect(readout.querySelector('.today-capacity-gauge__kicker')?.textContent).toBe('OVER');
    expect(readout.getAttribute('data-progress')).toBe('idle');
    expect(screen.queryByText(/% available/)).toBeNull();
  });

  it('shows Day clear when no remaining work is planned', () => {
    render(<TodayInstrument {...base} remainingWorkMins={0} />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('clear');
    expect(screen.getByText('Day clear')).toBeTruthy();
    expect(readout.querySelector('small')).toBeNull();
  });

  it('shows Outside work hours when this is not a work day', () => {
    render(<TodayInstrument {...base} isWorkDay={false} />);
    const readout = screen.getByTestId('today-capacity-gauge');

    expect(readout.getAttribute('data-capacity-state')).toBe('outside');
    expect(screen.getByText('Outside')).toBeTruthy();
    expect(readout.querySelectorAll('strong').length).toBe(1);
    expect(readout.querySelector('strong')?.textContent).toBe('Outside');
    expect(readout.getAttribute('data-progress')).toBe('idle');
    expect(readout.getAttribute('aria-label')).toContain('outside work hours');
    expect(readout.querySelector('small')).toBeNull();
  });


  it('uses the same centred ring geometry at compact and full dial sizes', () => {
    const { container } = render(<TodayInstrument {...base} capacityProgress01={0.625} />);
    const ring = container.querySelector('.today-capacity-gauge__ring');
    const arc = container.querySelector('.today-capacity-gauge__progress');
    expect(ring?.getAttribute('viewBox')).toBe('0 0 88 88');
    expect(arc?.getAttribute('cx')).toBe('44');
    expect(arc?.getAttribute('cy')).toBe('44');
    expect(arc?.getAttribute('r')).toBe('37');
    expect(container.querySelector('[data-progress="active"]')).toBeTruthy();
  });

  it('clamps only the supplied progress ratio and keeps the face idle without one', () => {
    const { container, rerender } = render(<TodayInstrument {...base} capacityProgress01={2} />);
    const arc = container.querySelector('.today-capacity-gauge__progress');
    expect(Number(arc?.getAttribute('stroke-dashoffset'))).toBe(0);
    rerender(<TodayInstrument {...base} capacityProgress01={-1} />);
    expect(container.querySelector('[data-progress="idle"]')).toBeTruthy();
    expect(container.querySelector('.today-capacity-gauge__progress')).toBeNull();
  });

  it('keeps mixed hour/minute labels compact while retaining the full accessible value', () => {
    render(<TodayInstrument {...base} minutesLeftToday={90} remainingWorkMins={60} />);
    const readout = screen.getByTestId('today-capacity-gauge');
    expect(readout.querySelector('strong')?.textContent).toBe('1h30m');
    expect(readout.getAttribute('aria-label')).toContain('About 1h 30m left');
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

  it('places secondary controls on a separate row beneath the balanced identity and dial hero', () => {
    const { container } = render(<TodayInstrument {...base} secondary={<div data-testid="instrument-secondary">Close the day · More</div>} />);
    const instrument = screen.getByTestId('today-instrument');
    const hero = instrument.querySelector('.ins-today-instrument__reference-header');
    const secondary = screen.getByTestId('instrument-secondary');
    expect(hero).toBeTruthy();
    expect(secondary.parentElement?.className).toContain('ins-today-instrument__secondary');
    expect(hero?.contains(secondary)).toBe(false);
    expect(container.querySelector('.today-capacity-gauge')).toBeTruthy();
  });

  it('uses a selected-day identity while keeping capacity hidden', () => {
    const { container } = render(<TodayInstrument {...base} selectedDateView />);
    expect(screen.getByRole('heading', { name: 'Selected day' })).toBeTruthy();
    expect(
      container.querySelector('.ins-today-instrument__capacity-readout')?.hasAttribute('hidden')
    ).toBe(true);
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
  });
});
