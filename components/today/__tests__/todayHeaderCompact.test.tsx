// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayHeader } from '@/components/TodayHeader';

afterEach(() => cleanup());

describe('TodayHeader compact day-object mode', () => {
  it('does not apply today overload styling to a selected past or future date', () => {
    const { container } = render(
      <TodayHeader
        overloaded
        weekdayLabel="Thursday"
        dateOnlyLabel="Dec 3"
        isWorkDay
        minutesLeftToday={0}
        remainingWorkMins={600}
        nowPercent={1}
        planWidthPercent={0}
        workStart="08:00"
        workEnd="16:00"
        geoAware={false}
        recalculatingRoute={false}
        currentBaseLabel={null}
        onRecalcRoute={vi.fn()}
        routeError={null}
        hasRoute={false}
        onViewMap={vi.fn()}
        datePickerControl={<button type="button">Choose date</button>}
        selectedDateView
        userId="test-user"
        commitments={[]}
        showRealityCheck={false}
        isDesktop
        compactDayObject
      />
    );
    expect(container.querySelector('.today-day-object-header')?.classList.contains('is-over')).toBe(false);
  });

  it('keeps the existing actions and capacity context without the old banner timeline', () => {
    const { container } = render(
      <TodayHeader
        overloaded={false}
        weekdayLabel="Monday"
        dateOnlyLabel="Nov 4"
        isWorkDay
        minutesLeftToday={240}
        remainingWorkMins={180}
        nowPercent={0.5}
        planWidthPercent={0.2}
        workStart="08:00"
        workEnd="16:00"
        geoAware
        recalculatingRoute={false}
        currentBaseLabel="Home"
        onRecalcRoute={vi.fn()}
        routeError={null}
        hasRoute
        routeDriveMins={30}
        onViewMap={vi.fn()}
        datePickerControl={<button type="button">Choose date</button>}
        userId="test-user"
        commitments={[]}
        onRealityCheck={vi.fn()}
        showRealityCheck
        isDesktop
        compactDayObject
        onDockIt={vi.fn()}
        deskContext={null}
        dayDepth={null}
        patternInsight={null}
      />
    );

    expect(screen.getByTestId('today-day-object-header')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(screen.getByText(/Monday, Nov 4/)).toBeTruthy();
    // Capture is a page-level action, not part of the header. Map and close-out
    // are deliberately secondary tools inside the desktop More panel.
    expect(screen.queryByRole('button', { name: /Capture/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Map$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reality check/ })).toBeNull();
    const utilityRow = screen.getByTestId('today-header-utility-row');
    expect(utilityRow.querySelector('.today-closeout-primary')).toBeNull();
    expect(utilityRow.querySelector('[aria-controls="today-desktop-overflow"]')?.textContent).toBe('More');
    expect(screen.getByRole('button', { name: 'Choose date' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Close the day/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('button', { name: /Map/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Close the day/ }).length).toBe(1);
    expect(screen.getByRole('button', { name: /Close the day/ }).textContent).toContain('Planned vs what happened');
    // Route refresh is only offered when the surface has geolocation context.
    expect(screen.queryByRole('button', { name: 'Update route' })).toBeNull();
    expect(container.querySelector('.today-timebar')).toBeNull();
    expect(screen.queryByText('DAY TIMELINE')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Day context' }));
    expect(screen.getByRole('region', { name: 'Day context' })).toBeTruthy();
    expect(screen.getByText('No reliable repeat-work signal yet.')).toBeTruthy();
  });

  it('reveals the Close the day prompt on desktop only when the workday reveal window is due', () => {
    const onRealityCheck = vi.fn();
    const props = {
      overloaded: false,
      weekdayLabel: 'Monday',
      dateOnlyLabel: 'Nov 4',
      isWorkDay: true,
      minutesLeftToday: 30,
      remainingWorkMins: 180,
      nowPercent: 0.5,
      planWidthPercent: 0.2,
      workStart: '08:00',
      workEnd: '16:00',
      geoAware: false,
      recalculatingRoute: false,
      currentBaseLabel: null,
      onRecalcRoute: vi.fn(),
      routeError: null,
      hasRoute: false,
      onViewMap: vi.fn(),
      datePickerControl: <button type="button">Choose date</button>,
      userId: 'test-user',
      commitments: [],
      onRealityCheck,
      showRealityCheck: true,
      showCloseDayOnToday: false,
      isDesktop: true,
      compactDayObject: true,
    };

    const first = render(<TodayHeader {...props} />);
    expect(first.container.querySelector('.today-closeout-primary')).toBeNull();
    cleanup();

    const second = render(<TodayHeader {...props} showCloseDayOnToday />);
    const utilityRow = screen.getByTestId('today-header-utility-row');
    const primary = utilityRow.querySelector('.today-closeout-primary');
    expect(primary?.textContent).toContain('Close the day');
    expect(primary?.textContent).toContain('Planned vs actual');
    fireEvent.click(primary!);
    expect(onRealityCheck).toHaveBeenCalledTimes(1);
    expect(second.container.querySelector('.today-closeout-primary--desktop')).toBeTruthy();
  });

  it('keeps Close the day in the phone More menu during the day and reveals the prompt when due', () => {
    const onRealityCheck = vi.fn();
    const props = {
      overloaded: false,
      weekdayLabel: 'Monday',
      dateOnlyLabel: 'Nov 4',
      isWorkDay: true,
      minutesLeftToday: 240,
      remainingWorkMins: 180,
      nowPercent: 0.5,
      planWidthPercent: 0.2,
      workStart: '08:00',
      workEnd: '16:00',
      geoAware: false,
      recalculatingRoute: false,
      currentBaseLabel: null,
      onRecalcRoute: vi.fn(),
      routeError: null,
      hasRoute: false,
      onViewMap: vi.fn(),
      onDockIt: vi.fn(),
      userId: 'test-user',
      commitments: [],
      onRealityCheck,
      showRealityCheck: true,
      isDesktop: false,
    };

    render(<TodayHeader {...props} />);
    const utilityRow = screen.getByTestId('today-header-utility-row');
    expect(utilityRow.querySelector('.today-closeout-primary')).toBeNull();
    expect(screen.queryByRole('button', { name: /Close the day/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menuClose = screen.getByRole('button', { name: /Close the day/ });
    expect(menuClose.closest('[data-testid="today-tools-panel"]')).toBeTruthy();
    expect(menuClose.textContent).toContain('Planned vs what happened');
    fireEvent.click(menuClose);
    expect(onRealityCheck).toHaveBeenCalledTimes(1);
    cleanup();

    render(<TodayHeader {...props} showCloseDayOnToday />);
    const revealed = screen.getByTestId('today-header-utility-row').querySelector('.today-closeout-primary');
    expect(revealed?.textContent).toContain('Close the day');
    expect(revealed?.textContent).toContain('Planned vs actual');
  });

  it('keeps the phone More menu entry while hiding the prompt when the day is closed', () => {
    render(
      <TodayHeader
        overloaded={false}
        weekdayLabel="Monday"
        dateOnlyLabel="Nov 4"
        isWorkDay
        minutesLeftToday={30}
        remainingWorkMins={0}
        nowPercent={0.9}
        planWidthPercent={0}
        workStart="08:00"
        workEnd="16:00"
        geoAware={false}
        recalculatingRoute={false}
        currentBaseLabel={null}
        onRecalcRoute={vi.fn()}
        routeError={null}
        hasRoute={false}
        onViewMap={vi.fn()}
        userId="test-user"
        commitments={[]}
        onRealityCheck={vi.fn()}
        showRealityCheck={false}
        showCloseDayOnToday
        isDesktop={false}
      />
    );
    expect(screen.getByTestId('today-header-utility-row').querySelector('.today-closeout-primary')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('button', { name: /Close the day/ }).closest('[data-testid="today-tools-panel"]')).toBeTruthy();
  });

  it('opens the Day dial from the desktop capacity ring button and returns focus on close', async () => {
    render(
      <TodayHeader
        overloaded={false}
        weekdayLabel="Monday"
        dateOnlyLabel="Nov 4"
        isWorkDay
        minutesLeftToday={240}
        remainingWorkMins={180}
        nowPercent={0.5}
        planWidthPercent={0.2}
        workStart="08:00"
        workEnd="16:00"
        geoAware={false}
        recalculatingRoute={false}
        currentBaseLabel={null}
        onRecalcRoute={vi.fn()}
        routeError={null}
        hasRoute={false}
        onViewMap={vi.fn()}
        datePickerControl={<button type="button">Choose date</button>}
        userId="test-user"
        commitments={[]}
        onDockIt={vi.fn()}
        onOpenTask={vi.fn()}
        isDesktop
        compactDayObject
      />
    );

    const trigger = screen.getByRole('button', { name: 'Open the day dial' });
    expect(trigger.className).toContain('today-day-object-header__dial');
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Left in the day')).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Preview time in the workday' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Room: 1h. Open details.' }));
    expect(screen.getByRole('button', { name: 'Add work' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close the day dial' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
