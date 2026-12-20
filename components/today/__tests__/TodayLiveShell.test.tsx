// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { TodayLiveShell } from '@/components/today/TodayLiveShell';
import { TodayDayObject } from '@/components/today/TodayDayObject';
import type { WaitingOnResult } from '@/lib/intelligence/waitingOn';

vi.mock('@/hooks/useSurfaceTransitionAssessment', () => ({
  useSurfaceTransitionAssessment: () => ({ assessment: null, loading: false, error: null }),
}));
vi.mock('@/lib/authedFetch', () => ({
  authedFetch: vi.fn(async () => ({ ok: true })),
  authedSend: vi.fn(async () => ({ ok: true, status: 200, data: {} })),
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

const RAW_LABELS = /Task offer:|Job handover:|Pushed task:|Meeting handover:|Suggested next step:|Suggested window:|Next step:|Normal for|Next on this job:/i;

function askWindowWaitingOn(): WaitingOnResult {
  return {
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
      kind: 'quote',
      kindLabel: 'Quote sent',
      ask: 'Quote for Henderson',
      weekday: 2,
      slot: 'morning',
      label: 'Tuesday morning',
      reason: 'Morgan answers on Tuesday mornings.',
      nextStep: 'send it then',
      line: 'For Morgan: Quote for Henderson. Suggested window: Tuesday morning. Next step: send it then.',
      source: 'person_learned',
      sampleCount: 3,
      ownerConfirms: true,
      startDate: '2026-12-15',
      startMinute: 420,
      endMinute: 720,
    },
  };
}

function waitingWithSierra(): WaitingOnResult {
  return {
    line: '2 waits are open.',
    items: [
      {
        id: 'offer:sierra-open',
        recorded: false,
        kind: 'team_task',
        sourceType: 'offer',
        sourceId: 'offer-sierra',
        title: 'Task offer: chase up Sierra Street quote',
        waitingOn: 'Miles Kuhtze',
        person: { key: 'user:user-miles', name: 'Miles Kuhtze' },
        timingBasis: 'person_learned',
        normalDays: 0,
        sinceDate: '2026-12-15',
        sinceLabel: 'since 5 days ago',
        followUpOn: null,
        followUpStatus: 'late',
        nextStep: 'Suggested next step: send a quiet message.',
        openDays: 5,
        late: true,
        lateLine: 'Open 5 days with Miles Kuhtze. Normal for Miles Kuhtze is less than a day. Suggested next step: send a quiet message.',
        line: 'Task offer: chase up Sierra Street quote — waiting on Miles Kuhtze since 5 days ago. Open 5 days with Miles Kuhtze. Normal for Miles Kuhtze is less than a day. Suggested next step: send a quiet message.',
        followUp: {
          kind: 'message',
          label: 'Message draft',
          text: 'Hi Miles, just following up on chase up Sierra Street quote. Is there an update?',
          ownerConfirms: true,
        },
        routeSuggestion: null,
        windowSuggestion: null,
        note: null,
        evidenceNote: null,
      },
      {
        id: 'wait-job-handover',
        recorded: true,
        kind: 'team_task',
        sourceType: 'job',
        sourceId: 'job-maritime',
        title: 'Job handover: Maritime Terrace',
        waitingOn: 'Miles Kuhtze',
        person: { key: 'name:mileskuhtze', name: 'Miles Kuhtze' },
        timingBasis: 'person_learned',
        normalDays: 0,
        sinceDate: '2026-12-15',
        sinceLabel: 'since 5 days ago',
        followUpOn: null,
        followUpStatus: 'late',
        nextStep: 'Suggested next step: send a quiet message.',
        openDays: 5,
        late: true,
        lateLine: 'Open 5 days with Miles Kuhtze. Normal for Miles Kuhtze is less than a day. Suggested next step: send a quiet message.',
        line: 'Job handover: Maritime Terrace — waiting on Miles Kuhtze since 5 days ago. Open 5 days with Miles Kuhtze. Normal for Miles Kuhtze is less than a day. Suggested next step: send a quiet message.',
        followUp: null,
        routeSuggestion: null,
        windowSuggestion: null,
        note: null,
        evidenceNote: null,
      },
    ],
    closed: [
      {
        id: 'offer:sierra-closed',
        recorded: false,
        kind: 'team_task',
        sourceType: 'offer',
        sourceId: 'offer-sierra-old',
        title: 'Task offer: chase up Sierra Street quote',
        waitingOn: 'Miles Kuhtze',
        closedAt: '2026-12-17T00:00:00.000Z',
        closedReason: 'team_task_completed',
        person: { key: 'user:user-miles', name: 'Miles Kuhtze' },
        route: null,
        sinceDate: '2026-12-10',
        reasonLine: 'closed when the team task was completed',
        whenLabel: 'on Thu 17 Dec',
        unblocked: "Next step on Today: Yen's to get back my harness and ropes.",
        line: "Task offer: chase up Sierra Street quote — closed when the team task was completed on Thu 17 Dec. Next step on Today: Yen's to get back my harness and ropes.",
      },
    ],
    empty: false,
    today: '2026-12-20',
    timing: [],
    personTiming: [],
    routeTiming: [],
    personRouteTiming: [],
    windowTiming: [],
    personWindowTiming: [],
    askSuggestion: null,
  };
}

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
    render(<TodayLiveShell {...dayObjectProps} waitingOn={askWindowWaitingOn()} />);
    const shell = screen.getByTestId('today-live-shell');
    const dayFigure = screen.getByTestId('today-day-object-contract');
    const ask = screen.getByTestId('today-ask-window');
    expect(dayFigure.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ask.textContent).toContain('Quote for Henderson');
    expect(ask.textContent).toContain('For Morgan');
    expect(ask.textContent).toContain('Tuesday morning');
    expect(ask.textContent).toContain('Morgan answers on Tuesday mornings. You confirm. Nothing is sent.');
    expect(ask.textContent).not.toMatch(RAW_LABELS);
    expect(screen.getByRole('button', { name: 'Confirm window' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    expect(shell.querySelectorAll('[data-testid="today-ask-window"]')).toHaveLength(1);
  });

  it('shows waiting items as cards with short copy and actions, never raw server prose', () => {
    render(<TodayLiveShell {...dayObjectProps} waitingOn={waitingWithSierra()} />);
    const shell = screen.getByTestId('today-live-shell');
    expect(screen.getByRole('heading', { level: 2, name: 'Waiting on' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Chase up Sierra Street quote' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Maritime Terrace' })).toBeTruthy();
    expect(screen.getByTestId('today-waiting').textContent).toMatch(/Waiting on Miles Kuhtze · 5 days · longer than usual/);
    expect(screen.getByRole('button', { name: 'Copy message' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark done' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dismiss Chase up Sierra Street quote' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open job' }).getAttribute('href')).toBe('/jobs/job-maritime');
    expect(shell.querySelectorAll('[data-testid="today-waiting-card"]')).toHaveLength(2);
    expect(shell.textContent).not.toMatch(RAW_LABELS);
    expect(shell.textContent).not.toContain('closed when the team task was completed');
    expect(shell.textContent).not.toContain("Yen's to get back my harness");
  });

  it('dismisses a waiting card from Today', () => {
    render(<TodayLiveShell {...dayObjectProps} waitingOn={waitingWithSierra()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Chase up Sierra Street quote' }));
    expect(screen.queryByRole('heading', { name: 'Chase up Sierra Street quote' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Maritime Terrace' })).toBeTruthy();
  });

  it('renders no waiting section and no fallback text while waits are loading or empty', () => {
    const { container, rerender } = render(<TodayLiveShell {...dayObjectProps} waitingOn={null} />);
    expect(screen.queryByTestId('today-waiting')).toBeNull();
    expect(screen.queryByTestId('today-ask-window')).toBeNull();
    expect(container.textContent).not.toMatch(RAW_LABELS);
    const empty = askWindowWaitingOn();
    rerender(<TodayLiveShell {...dayObjectProps} waitingOn={{ ...empty, askSuggestion: null }} />);
    expect(screen.queryByTestId('today-waiting')).toBeNull();
    expect(container.textContent).not.toMatch(/Loading|waiting on anyone/i);
  });
});
