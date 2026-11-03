// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayHeader } from '@/components/TodayHeader';

vi.mock('@/components/GearMenu', () => ({ default: () => <button type="button">Settings</button> }));

afterEach(() => cleanup());

function renderMobileTodayHeader() {
  const props = {
    overloaded: false,
    weekdayLabel: 'Thursday',
    dateOnlyLabel: 'Oct 15',
    isWorkDay: true,
    minutesLeftToday: 240,
    remainingWorkMins: 180,
    nowPercent: 0.5,
    planWidthPercent: 0.25,
    workStart: '08:00',
    workEnd: '16:00',
    geoAware: false,
    recalculatingRoute: false,
    currentBaseLabel: null,
    onRecalcRoute: vi.fn(),
    routeError: null,
    hasRoute: false,
    routeDriveMins: 0,
    onViewMap: vi.fn(),
    onDockIt: vi.fn(),
    userId: 'user-1',
    commitments: [
      {
        id: 'meeting-1',
        title: 'Project review',
        start_at: '2026-10-15T10:00:00',
        end_at: '2026-10-15T10:30:00',
        all_day: false,
        kind: 'meeting' as const,
        href: '/meetings/meeting-1',
      },
    ],
    isDesktop: false,
    dayDepth: {
      clockRemainingMins: 240,
      usableMins: 60,
      fixedMins: 30,
      plannedTaskMins: 120,
      travelMins: 0,
      fitsNow: ['Send the invoice'],
      dayRead: 'Your day is on track.',
      commitmentMarkers: [],
    },
  };
  const view = render(<TodayHeader {...props} />);
  return { ...view, props };
}

describe('R9 segmented mobile Today composition', () => {
  it('makes day identity, capacity, spatial fixed points, and Capture the primary composition', () => {
    const { container } = renderMobileTodayHeader();

    expect(container.querySelector('[data-testid="today-redesign-mobile"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Oct 15' })).toBeTruthy();
    expect(screen.getByText('About 1h left')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Shape of the day' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'How the day unfolds' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Morning' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Midday' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Afternoon' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Evening' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Project review.*Open details/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Capture Add something to the day/i })).toBeTruthy();
    expect(screen.queryByText('DAY TIMELINE')).toBeNull();
    expect(screen.queryByTestId('today-day-field')).toBeNull();
    expect(screen.queryByText('YOUR DAY, IN VIEW')).toBeNull();
  });

  it('keeps capacity fit authoritative and communicates overload without changing calculations', () => {
    const { props } = renderMobileTodayHeader();
    props.overloaded = true;
    props.remainingWorkMins = 300;
    // Keep the fixture's capacity model consistent: 300m of planned work
    // against 240m usable time should communicate a 60m shortfall.
    props.dayDepth.usableMins = 240;
    cleanup();
    render(<TodayHeader {...props} />);

    expect(screen.getByText('About 1h short')).toBeTruthy();
    expect(screen.getByText('Not all of this fits today.')).toBeTruthy();
  });

  it('opens map and capture only through explicit user actions', () => {
    const { props } = renderMobileTodayHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Map / route' }));
    expect(props.onViewMap).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Capture Add something to the day/i }));
    expect(props.onDockIt).toHaveBeenCalledTimes(1);
  });

  it('reveals day context and route tools on demand', () => {
    const { props } = renderMobileTodayHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Day context' }));
    expect(screen.getByRole('region', { name: 'Day context' })).toBeTruthy();
    expect(screen.getByText('Send the invoice')).toBeTruthy();

    props.geoAware = true;
    cleanup();
    render(<TodayHeader {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    expect(screen.getByRole('region', { name: 'Today tools' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh route' }));
    expect(props.onRecalcRoute).toHaveBeenCalledTimes(1);
  });
});
