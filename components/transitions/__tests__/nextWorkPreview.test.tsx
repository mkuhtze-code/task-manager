// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TransitionImpactReviewDialog from '@/components/transitions/TransitionImpactReviewDialog';

afterEach(() => cleanup());

const nextWork = {
  taskId: 'task-a',
  title: 'Check quote at Bramble Close',
  windowLabel: '09:00–09:30',
  why: ['Stored estimate 30m', 'Fits in the day'],
  unknownEstimate: false,
  unknownTravel: false,
};

const top = () => render(
  <TransitionImpactReviewDialog state={{
    kind: 'preview',
    result: {
      impacts: [],
      sequence: [],
      baselineStatusCounts: {},
      projectedStatusCounts: {},
      dateOnlyChanges: [{
        jobId: 'job-1',
        title: 'Bramble Close',
        fromDate: '2026-03-02',
        toDate: '2026-03-04',
        nextWorkChanges: [
          { date: '2026-03-02', role: 'source', before: nextWork, after: nextWork },
          { date: '2026-03-04', role: 'destination', before: null, after: null },
        ],
      }],
    },
  }} onConfirm={vi.fn()} onCancel={vi.fn()} />
);

describe('Job date preview next work', () => {
  it('shows next work before and after for source and destination dates', () => {
    top();

    const panel = screen.getByTestId('job-preview-next-work');
    expect(panel.textContent).toContain('Next work · before → after');
    expect(panel.textContent).toContain('Source day · 2026-03-02');
    expect(panel.textContent).toContain('Before: Check quote at Bramble Close · 09:00–09:30');
    expect(panel.textContent).toContain('After: Check quote at Bramble Close · 09:00–09:30');
    expect(panel.textContent).toContain('Destination day · 2026-03-04');
    expect(panel.textContent).toContain('No open task on this date.');
  });

  it('has no move or undo control in the date-only preview', () => {
    top();

    expect(screen.queryByRole('button', { name: /move/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /undo/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue and save' })).toBeTruthy();
  });
});
