// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayHeader } from '@/components/TodayHeader';

afterEach(() => cleanup());

const base = {
  overloaded: false,
  weekdayLabel: 'Monday',
  dateOnlyLabel: '2 Mar',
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
  userId: 'test-user',
  commitments: [],
  showRealityCheck: false,
};

describe('Today layer contract', () => {
  it('states committed and remaining time in the desktop day header', () => {
    const { container } = render(
      <TodayHeader {...base} isDesktop compactDayObject deskContext={null} dayDepth={null} />
    );

    const header = container.querySelector('.today-day-object-header');
    expect(header).toBeTruthy();
    expect(header?.getAttribute('aria-label')).toBe('Today context');

    const text = header?.textContent ?? '';
    expect(text).toMatch(/Today/);
    expect(text).toMatch(/Monday, 2 Mar/);
    // The day read and both numbers, not the gauge alone.
    expect(text).toMatch(/About 4h clear/);
    expect(text).toMatch(/COMMITTED/);
    expect(text).toMatch(/3h/);
    expect(text).toMatch(/WORKDAY LEFT/);
    expect(text).toMatch(/4h/);
    // Capture stays a frame action; the header must not add a second entry.
    expect(container.querySelector('[data-testid="surface-capture-primary"]')).toBeNull();
    expect(container.textContent).not.toMatch(/Capture/);
  });

  it('keeps the same committed and remaining read on the phone header', () => {
    const { container } = render(<TodayHeader {...base} isDesktop={false} />);

    expect(container.querySelector('[data-testid="today-instrument"]')).toBeTruthy();
    expect(container.textContent).toMatch(/About 4h clear/);
    expect(container.textContent).toMatch(/COMMITTED/);
    expect(container.textContent).toMatch(/WORKDAY LEFT/);
  });

  it('hides today capacity figures on a selected past or future day', () => {
    const { container } = render(
      <TodayHeader
        {...base}
        isDesktop
        compactDayObject
        selectedDateView
        selectedDateLabel="Past day"
      />
    );

    const text = container.textContent ?? '';
    expect(text).toMatch(/Past day/);
    expect(text).not.toMatch(/committed/i);
    expect(text).not.toMatch(/workday left/i);
  });
});
