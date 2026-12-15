// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import SurfaceTransitionPanel from '@/components/transitions/SurfaceTransitionPanel';

afterEach(() => cleanup());

const empty = {
  day: '2026-03-02',
  timeZone: 'Europe/London',
  transitions: [],
  disruptions: [],
  sequence: [],
  dateOnlyJobs: [],
  evidence: { routeEvidence: 'not_assessed', firstWindow: 'unknown', missingTravelEvidenceRemainsUnknown: true, note: '' },
};

const withTransition = {
  ...empty,
  transitions: [{
    id: 'tr-1',
    from: { id: 'a' },
    to: { id: 'b' },
    status: 'clear',
    evidence: { status: 'known', durationMins: 10 },
    availableMins: 15,
    slackMins: 5,
  }],
  sequence: [{ id: 'a', title: 'First stop' }, { id: 'b', title: 'Second stop' }],
};

describe('SurfaceTransitionPanel', () => {
  it('does not render an empty day movement panel when there are no transitions', () => {
    const { container } = render(
      <SurfaceTransitionPanel assessment={empty as never} loading={false} error={null} day="2026-03-02" surface="jobs" />
    );
    expect(container.textContent).toBe('');
  });

  it('uses owner wording rather than internal engine labels', () => {
    const { container } = render(
      <SurfaceTransitionPanel assessment={withTransition as never} loading={false} error={null} day="2026-03-02" surface="jobs" />
    );
    expect(container.textContent).not.toContain('SHARED TRANSITION ENGINE');
    expect(container.textContent).not.toContain('Saved route evidence is used only when adjacent');
    expect(container.textContent).toContain('Read-only check');
  });
});
