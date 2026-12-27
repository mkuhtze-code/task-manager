// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PatternsView from '@/components/patterns/PatternsView';
import type { GeneratePatternsResult, PatternCard } from '@/lib/patterns/generatePatterns';

afterEach(cleanup);

const EMPTY: GeneratePatternsResult = { patterns: [], archive: [], waiting: [] };

const card: PatternCard = {
  id: 'duration:site-visit',
  kind: 'duration',
  label: 'site visit',
  claim: 'Site visit takes about 1h 40m, not the 1h you usually allow.',
  consequence: 'You plan 1h for each one, so days with site visit run about 40m over.',
  count: 3,
  period: '3 times, 1 Dec – 9 Dec',
  firstSeen: '2026-12-01T10:00:00.000Z',
  lastSeen: '2026-12-09T10:00:00.000Z',
  examples: [
    {
      id: '1',
      label: 'Site visit at Matakana',
      date: '2026-12-09T10:00:00.000Z',
      dateLabel: '9 Dec',
      meta: 'took 1h 44m · planned 1h',
    },
    {
      id: '2',
      label: 'Site visit at Bramble',
      date: '2026-12-05T10:00:00.000Z',
      dateLabel: '5 Dec',
      meta: 'took 1h 40m · planned 1h',
    },
  ],
  action: {
    kind: 'duration_rule',
    buttonLabel: 'Use 1h 40m for site visit',
    preview: 'Capture will offer 1h 40m for tasks like “Site visit at Matakana”.',
    payload: { tokens: ['site', 'visit'], mins: 100, label: 'site visit' },
  },
  score: 10,
  applied: null,
};

const baseProps = {
  loading: false,
  error: null,
  onRetry: vi.fn(),
  busyKey: null,
  actionError: null,
  onApply: vi.fn(),
  onDismiss: vi.fn(),
  onUndo: vi.fn(),
};

describe('PatternsView', () => {
  it('shows a calm empty state that says what it learns from and hides junk near-misses', () => {
    const { container } = render(
      <PatternsView {...baseProps} result={{ ...EMPTY, waiting: [] }} />
    );
    expect(screen.getByText('Nothing strong enough to act on yet.')).toBeTruthy();
    expect(container.textContent).toMatch(/when you add and finish it/);
    expect(container.textContent).toMatch(/different days/);
    expect(container.textContent).not.toMatch(/Almost there/);
    expect(container.querySelector('.pk-empty-note')).toBeTruthy();
  });

  it('shows a meaningful near-miss only when the result supplies one', () => {
    const { container } = render(
      <PatternsView
        {...baseProps}
        result={{
          ...EMPTY,
          waiting: ['“site visit” shows the same time gap 4 times, but the newest example is from Jun.'],
        }}
      />
    );
    expect(container.textContent).toMatch(/Almost there/);
    expect(container.textContent).toMatch(/newest example is from Jun/);
  });

  it('shows the claim, evidence and consequence, and confirms before applying', () => {
    render(<PatternsView {...baseProps} result={{ ...EMPTY, patterns: [card] }} />);
    expect(screen.getByText(card.claim)).toBeTruthy();
    expect(screen.getByText(card.consequence)).toBeTruthy();
    expect(screen.getByText('See the 3 examples')).toBeTruthy();
    expect(screen.getByText('Site visit at Matakana')).toBeTruthy();

    // Tapping the action shows exactly what will change before confirm.
    fireEvent.click(screen.getByRole('button', { name: 'Use 1h 40m for site visit' }));
    expect(screen.getByText(card.action.preview)).toBeTruthy();
    expect(baseProps.onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply change' }));
    expect(baseProps.onApply).toHaveBeenCalledWith(card);
  });

  it('lets the owner dismiss as not true', () => {
    render(<PatternsView {...baseProps} result={{ ...EMPTY, patterns: [card] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not true — hide this' }));
    expect(baseProps.onDismiss).toHaveBeenCalledWith(card);
  });

  it('shows an applied change with undo, and archive items with restore', () => {
    const appliedCard: PatternCard = {
      ...card,
      applied: {
        actionId: 'a1',
        kind: 'duration_rule',
        summary: 'Capture now offers 1h 40m for site visit.',
        action: {
          id: 'a1',
          pattern_key: card.id,
          kind: 'duration_rule',
          label: card.label,
          summary: 'Capture now offers 1h 40m for site visit.',
          payload: { tokens: ['site', 'visit'], mins: 100 },
          active: true,
        },
      },
    };
    const { container } = render(
      <PatternsView {...baseProps} result={{ ...EMPTY, patterns: [appliedCard] }} />
    );
    expect(screen.getByText('Capture now offers 1h 40m for site visit.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(baseProps.onUndo).toHaveBeenCalledWith(appliedCard.applied!.action);

    cleanup();
    render(
      <PatternsView
        {...baseProps}
        result={{
          ...EMPTY,
          archive: [
            {
              id: 'dismissed:1',
              claim: 'Old claim',
              consequence: null,
              action: {
                id: 'dismiss-1',
                pattern_key: 'dismissed:1',
                kind: 'dismissed',
                label: 'old',
                summary: 'Hidden.',
                payload: {},
                active: true,
              },
            },
          ],
        }}
      />
    );
    fireEvent.click(screen.getByText(/Hidden or applied earlier/));
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(baseProps.onUndo).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'dismiss-1' })
    );
    expect(container).toBeTruthy();
  });
});
