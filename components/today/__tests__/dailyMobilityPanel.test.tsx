// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authedGet: vi.fn(),
  authedFetch: vi.fn(),
}));

vi.mock('@/lib/authedFetch', () => ({
  authedGet: mocks.authedGet,
  authedFetch: mocks.authedFetch,
}));

import DailyMobilityPanel from '@/components/today/DailyMobilityPanel';

const PLAN = {
  status: 'feasible',
  totalDriveMins: 20,
  stops: [],
  unlocatedStopIds: [],
  unverifiedLegs: [],
  conflicts: [],
  notes: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authedGet.mockResolvedValue({
    ok: true,
    status: 200,
    data: {
      assessment: { home: PLAN, office: null, comparison: null },
      workLocation: {
        preference: 'home',
        override: null,
        intended: 'home',
        source: 'weekday_preference',
        requiresUserChoice: false,
      },
    },
  });
});

afterEach(() => cleanup());

describe('DailyMobilityPanel in Day tools', () => {
  it('uses one ordinary Day tools row and starts the assessment from it', async () => {
    render(<DailyMobilityPanel date="2026-03-02" variant="dayTool" />);

    expect(screen.queryByText('MOVEMENT')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Daily mobility' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Assess routes/ })).toBeNull();

    const row = screen.getByRole('button', { name: /Daily mobility/ });
    expect(row.className).toContain('today-tool-card');
    expect(row.textContent).toContain('Compare Home and Office routes');
    expect(row.textContent).toContain('Open');

    fireEvent.click(row);
    await waitFor(() => expect(screen.getByText(/20 min driving/)).toBeTruthy());
    expect(mocks.authedGet).toHaveBeenCalledWith('/api/mobility/day-assessment?date=2026-03-02&includeMap=1');
    expect(row.textContent).toContain('Refresh');
  });

  it('keeps the full panel on the Travel page by default', () => {
    render(<DailyMobilityPanel date="2026-03-02" />);

    expect(screen.getByText('MOVEMENT')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Daily mobility' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Assess routes' })).toBeTruthy();
  });
});
