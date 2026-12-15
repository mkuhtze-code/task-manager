// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { TodayLiveShell } from '@/components/today/TodayLiveShell';
import { TodayDayObject } from '@/components/today/TodayDayObject';

vi.mock('@/hooks/useSurfaceTransitionAssessment', () => ({
  useSurfaceTransitionAssessment: () => ({ assessment: null, loading: false, error: null }),
}));

vi.mock('@/components/today/TodayDayObject', () => ({
  TodayDayObject: () => <div data-testid="today-day-object-contract">Day figure</div>,
}));

afterEach(() => cleanup());

const dayObjectProps = {
  taskLoadError: null,
  isDesktop: false,
  rowProps: {},
  onCarry: vi.fn(),
  onDismissMetadata: vi.fn(),
} as unknown as ComponentProps<typeof TodayDayObject>;

describe('TodayLiveShell composition contract', () => {
  it('mounts exactly one day figure and no secondary day structure', () => {
    const { container } = render(<TodayLiveShell {...dayObjectProps} />);
    expect(screen.getByTestId('today-live-shell')).toBeTruthy();
    expect(screen.getByTestId('today-day-object-contract')).toBeTruthy();
    expect(container.querySelectorAll('[data-testid="today-day-object-contract"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="today-day-segments"]')).toBeNull();
    expect(container.querySelector('.today-task-list, .today-work-field, .today-period-grid')).toBeNull();
  });

  it('places optional trip context before the figure, without adding another day surface', () => {
    const { container } = render(
      <TodayLiveShell
        {...dayObjectProps}
        travelRegimeLabel="Travel day"
        travelTripId="trip-1"
        travelTripName="Wellington"
      />,
    );
    const shell = screen.getByTestId('today-live-shell');
    expect(shell.firstElementChild?.getAttribute('role')).toBe('status');
    expect(shell.lastElementChild?.getAttribute('data-testid')).toBe('today-day-object-contract');
    expect(container.querySelectorAll('[data-testid="today-day-object-contract"]')).toHaveLength(1);
    expect(container.querySelector('.today-travel-regime')?.textContent).toBe('Travel day Wellington →');
  });
});
