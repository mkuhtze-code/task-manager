// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayHeader } from '@/components/TodayHeader';

vi.mock('@/components/GearMenu', () => ({ default: () => <button type="button">Settings</button> }));
const teamsState = vi.hoisted(() => ({ hasTeam: false }));
vi.mock('@/components/teams/TeamNavProvider', () => ({
  useTeamsNav: () => ({ hasTeam: teamsState.hasTeam }),
}));

afterEach(() => {
  teamsState.hasTeam = false;
  cleanup();
});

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
      usableMins: 240,
      fixedMins: 30,
      plannedTaskMins: 120,
      travelMins: 0,
      committedMins: 180,
      fitsNow: ['Send the invoice'],
      dayRead: 'Your day is on track.',
      commitmentMarkers: [],
    },
  };
  const view = render(<TodayHeader {...props} />);
  return { ...view, props };
}

describe('compact mobile Today composition', () => {
  it('keeps the compact identity and capacity without a competing Capture CTA or period grid', () => {
    const { container } = renderMobileTodayHeader();

    expect(container.querySelector('[data-testid="today-redesign-mobile"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(container.querySelector('[data-testid="today-instrument"] h1')?.textContent).toBe('Today');
    expect(screen.getByText('Thursday, Oct 15')).toBeTruthy();
    expect(screen.getByText('4h left')).toBeTruthy();
    expect(screen.queryByText(/% available/)).toBeNull();
    expect(container.querySelector('[data-capacity-state="available"]')).not.toBeNull();
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
    expect(screen.queryByTestId('today-day-segments')).toBeNull();
    expect(screen.queryByText('How the day unfolds')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Shape of the day' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Project review/ })).toBeNull();
    expect(screen.queryByText('DAY TIMELINE')).toBeNull();
    expect(screen.queryByTestId('today-day-field')).toBeNull();
    expect(screen.queryByText('YOUR DAY, IN VIEW')).toBeNull();
  });

  it('keeps close-out in More during the day and reveals it below the mobile hero when due', () => {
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
      commitments: [],
      isDesktop: false,
      showRealityCheck: true,
      onRealityCheck: vi.fn(),
    };
    const view = render(<TodayHeader {...props} />);
    const utilityRow = screen.getByTestId('today-header-utility-row');
    expect(utilityRow.querySelector('.today-closeout-primary')).toBeNull();
    expect(screen.queryByRole('button', { name: /Close the day/ })).toBeNull();
    expect(utilityRow.querySelector('[aria-controls="today-mobile-overflow"]')?.textContent).toBe('More');
    expect(view.container.querySelector('.ins-today-instrument__reference-header')?.contains(utilityRow)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menuEntry = screen.getByRole('button', { name: /Close the day/ });
    expect(menuEntry.closest('[data-testid="today-tools-panel"]')).toBeTruthy();
    expect(menuEntry.textContent).toContain('Planned vs what happened');
    cleanup();

    render(<TodayHeader {...props} showCloseDayOnToday />);
    const revealed = screen.getByTestId('today-header-utility-row').querySelector('.today-closeout-primary');
    expect(revealed?.textContent).toContain('Close the day');
    expect(revealed?.textContent).toContain('Planned vs actual');
  });

  it('shows Teams in the mobile header only when the caller owns or belongs to a team', () => {
    teamsState.hasTeam = false;
    renderMobileTodayHeader();
    expect(screen.queryByRole('link', { name: 'Teams' })).toBeNull();
    cleanup();

    teamsState.hasTeam = true;
    const { container } = renderMobileTodayHeader();
    const link = screen.getByRole('link', { name: 'Teams' });
    expect(link.getAttribute('href')).toBe('/teams');
    expect(link.textContent).toBe('Teams');
    expect(screen.getByTestId('today-header-utility-row').contains(link)).toBe(true);
    expect(container.querySelector('.today-redesign-mobile__quick-actions')?.contains(link)).toBe(true);
  });

  it('uses the same capacity wording in compact desktop and mobile', () => {
    const { props } = renderMobileTodayHeader();
    cleanup();
    render(<TodayHeader {...props} isDesktop />);
    expect(screen.getByText('4h left')).toBeTruthy();

    cleanup();
    render(<TodayHeader {...props} isDesktop overloaded remainingWorkMins={300} dayDepth={{ ...props.dayDepth, usableMins: 240, fixedMins: 0, plannedTaskMins: 300, committedMins: 300 }} />);
    expect(screen.getByText('1h short')).toBeTruthy();
    expect(screen.getByTestId('today-capacity-gauge').getAttribute('aria-label')).toContain('over capacity');
    expect(screen.getByTestId('today-capacity-gauge').querySelector('.today-capacity-gauge__kicker')?.textContent).toBe('OVER');
  });

  it('keeps capacity fit authoritative and communicates overload without changing calculations', () => {
    const { props } = renderMobileTodayHeader();
    props.overloaded = true;
    props.remainingWorkMins = 300;
    // Keep the fixture's capacity model consistent: 300m of planned work
    // against 240m usable time should communicate a 60m shortfall.
    props.dayDepth.usableMins = 240;
    props.dayDepth.plannedTaskMins = 300;
    props.dayDepth.fixedMins = 0;
    props.dayDepth.committedMins = 300;
    cleanup();
    render(<TodayHeader {...props} />);

    expect(screen.getByText('1h short')).toBeTruthy();
    expect(screen.getByTestId('today-capacity-gauge').getAttribute('aria-label')).toContain('over capacity');
    expect(screen.getByTestId('today-capacity-gauge').querySelector('.today-capacity-gauge__kicker')?.textContent).toBe('OVER');
    expect(screen.queryByText(/% available/)).toBeNull();
    expect(screen.queryByText('5h planned')).toBeNull();
    expect(screen.queryByText('Not all of this fits today.')).toBeNull();
  });

  it('keeps utilities out of the default header and opens map from More', () => {
    const { props } = renderMobileTodayHeader();

    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open map' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reality check' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open map' }));
    expect(props.onViewMap).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('today-capture-primary')).toBeNull();
    expect(props.onDockIt).not.toHaveBeenCalled();
  });

  it('keeps Daily Mobility inside More rather than the primary Today flow', () => {
    const { props } = renderMobileTodayHeader();
    cleanup();
    const { container } = render(<TodayHeader {...props} moreContent={<section aria-label="Daily mobility">Mobility assessment</section>} />);
    expect(screen.queryByRole('region', { name: 'Daily mobility' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('region', { name: 'Daily mobility' })).toBeTruthy();
    expect(container.querySelector('[data-testid="today-tools-panel"]')?.contains(screen.getByRole('region', { name: 'Daily mobility' }))).toBe(true);
  });

  it('reveals route tools inside the single overflow panel', () => {
    const { props } = renderMobileTodayHeader();

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('region', { name: 'Today tools' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open map' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Day context' })).toBeNull();
    // Settings is a fixed shell control, not a row inside this panel.
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();

    props.geoAware = true;
    cleanup();
    render(<TodayHeader {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh route' }));
    expect(props.onRecalcRoute).toHaveBeenCalledTimes(1);
  });
});
