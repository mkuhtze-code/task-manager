// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { TodayLiveShell } from '@/components/today/TodayLiveShell';
import { TodayDayObject } from '@/components/today/TodayDayObject';

vi.mock('@/hooks/useSurfaceTransitionAssessment', () => ({
  useSurfaceTransitionAssessment: () => ({ assessment: null, loading: false, error: null }),
}));
vi.mock('@/lib/authedFetch', () => ({
  authedFetch: vi.fn(async () => ({ ok: true })),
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

  it('puts one ask-window suggestion under the what-next work, never above it', () => {
    const waitingOn = {
      line: 'Nothing is waiting on anyone.',
      items: [],
      closed: [],
      empty: true,
      today: '2026-12-14',
      timing: [],
      personTiming: [],
      routeTiming: [],
      personRouteTiming: [],
      windowTiming: [],
      personWindowTiming: [],
      askSuggestion: {
        waitId: 'ask-quote',
        person: { key: 'name:morgan', name: 'Morgan' },
        personName: 'Morgan',
        kind: 'quote' as const,
        kindLabel: 'Quote sent',
        ask: 'Quote for Henderson',
        weekday: 2,
        slot: 'morning' as const,
        label: 'Tuesday morning',
        reason: 'Morgan answers on Tuesday mornings.',
        nextStep: 'send it then',
        line: 'For Morgan: Quote for Henderson. Suggested window: Tuesday morning. Next step: send it then.',
        source: 'person_learned' as const,
        sampleCount: 3,
        ownerConfirms: true as const,
        startDate: '2026-12-15',
        startMinute: 420,
        endMinute: 720,
      },
    };
    render(<TodayLiveShell {...dayObjectProps} waitingOn={waitingOn} />);
    const shell = screen.getByTestId('today-live-shell');
    const dayFigure = screen.getByTestId('today-day-object-contract');
    const ask = screen.getByTestId('today-ask-window');
    expect(dayFigure.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ask.textContent).toContain('For Morgan: Quote for Henderson. Suggested window: Tuesday morning. Next step: send it then.');
    expect(ask.textContent).toContain('Morgan answers on Tuesday mornings. You confirm. Nothing is sent.');
    expect(screen.getByRole('button', { name: 'Confirm window' })).toBeTruthy();
    expect(shell.querySelectorAll('[data-testid="today-ask-window"]')).toHaveLength(1);
  });
});
