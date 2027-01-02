// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import WorkHabitsReport from '@/components/analytics/WorkHabitsReport';
import type { WorkHabitReport } from '@/lib/analytics/workHabits';
import { HABIT_METHODS, HABIT_REFERENCES } from '@/lib/analytics/workHabits';

afterEach(cleanup);

const REPORT: WorkHabitReport = {
  rangeDays: 90,
  rangeStart: '2026-09-28',
  rangeEnd: '2026-12-26',
  rangeLabel: '28 Sep – 26 Dec',
  coverage: {
    doneTasks: 23,
    createdTasks: 28,
    openTasks: 5,
    meetings: 11,
    activeDays: 34,
    zeroDays: 56,
    daysInRange: 90,
  },
  findings: [
    {
      id: 'plan-slip',
      category: 'planning',
      categoryLabel: 'Plan versus done',
      headline: '78% of planned work slips past its day',
      dataShows: '18 of 23 planned tasks finished after their planned day (78%).',
      researchSays: 'People tend to be too optimistic about how much work will fit.',
      citation: 'Kahneman & Tversky (1979); Gollwitzer (1999)',
      sourceKeys: ['kahneman_tversky_1979', 'gollwitzer_1999'],
      tryThis: 'Give tomorrow’s most important task a start time and place, not only a day.',
      confidence: 'high',
      confidenceReason: 'Based on 23 planned tasks over 90 days.',
      sampleSize: 23,
    },
  ],
  omitted: [{ category: 'estimating', label: 'Estimating' }],
  references: HABIT_REFERENCES.filter((ref) =>
    ['kahneman_tversky_1979', 'gollwitzer_1999'].includes(ref.key)
  ),
  methods: HABIT_METHODS,
};

describe('WorkHabitsReport', () => {
  it('shows each finding with data, research, action, confidence and a closed methods panel', () => {
    const { container } = render(<WorkHabitsReport report={REPORT} />);

    expect(screen.getByRole('heading', { name: 'How you work' })).toBeTruthy();
    expect(container.textContent).toContain('High confidence');
    expect(container.textContent).toContain('78% of planned work slips past its day');
    expect(container.textContent).toContain('18 of 23 planned tasks');
    expect(container.textContent).toContain('Kahneman & Tversky (1979)');
    expect(container.textContent).toContain('Give tomorrow’s most important task');
    expect(container.textContent).toContain('Too little data yet: Estimating.');
    expect(container.textContent).toContain('Based on 23 planned tasks over 90 days.');

    const details = container.querySelector('details.wh-help') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    expect(container.textContent).toContain('How each measure is computed');
    expect(container.textContent).toContain('Meetings, focus blocks and task switching');
  });

  it('shows a calm empty state and no findings for a thin account', () => {
    const { container } = render(
      <WorkHabitsReport
        report={{ ...REPORT, findings: [], references: [], omitted: REPORT.omitted }}
      />
    );
    expect(container.textContent).toContain('Too little data yet.');
    expect(container.querySelector('.wh-card')).toBeNull();
  });
});
