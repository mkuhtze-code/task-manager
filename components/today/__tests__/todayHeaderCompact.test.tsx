// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayHeader } from '@/components/TodayHeader';

afterEach(() => cleanup());

describe('TodayHeader compact day-object mode', () => {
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
    expect(screen.getByRole('button', { name: /Capture/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reality check' })).toBeTruthy();
    const utilityRow = screen.getByTestId('today-header-utility-row');
    expect(utilityRow.querySelector('.today-closeout-primary')).toBeTruthy();
    expect(utilityRow.querySelector('[aria-controls="today-desktop-overflow"]')?.textContent).toBe('More');
    expect(utilityRow.querySelector('.today-closeout-primary')?.textContent).toContain('Close the day');
    expect(screen.getByRole('button', { name: 'Update route' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose date' })).toBeTruthy();
    expect(container.querySelector('.today-timebar')).toBeNull();
    expect(screen.queryByText('DAY TIMELINE')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Day context' }));
    expect(screen.getByRole('region', { name: 'Day context' })).toBeTruthy();
    expect(screen.getByText('No reliable repeat-work signal yet.')).toBeTruthy();
  });
});
