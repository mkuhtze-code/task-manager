// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import WorkHabitsReport from '@/components/analytics/WorkHabitsReport';
import type { WorkHabitReport } from '@/lib/analytics/workHabits';
import { HABIT_METHODS } from '@/lib/analytics/workHabits';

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
      headline: '78% of your planned work slips past its day',
      dataShows: 'You finished 18 of 23 planned tasks after their planned day (78%).',
      researchSays: 'It is easy to plan for a fuller day than a day really holds.',
      tryThis: 'Give tomorrow’s most important task a start time and a place, not only a day.',
      confidence: 'high',
      confidenceReason: 'We have seen this on 23 planned tasks over 90 days, so it is a solid read.',
      sampleSize: 23,
    },
  ],
  omitted: [{ category: 'estimating', label: 'Estimating' }],
  methods: HABIT_METHODS,
};

describe('WorkHabitsReport', () => {
  it('shows each point with its numbers, plain why, action, confidence and a closed methods panel', () => {
    const { container } = render(<WorkHabitsReport report={REPORT} />);
    const text = container.textContent ?? '';

    expect(screen.getByRole('heading', { name: 'How you work' })).toBeTruthy();
    expect(text).toContain('Solid read');
    expect(text).toContain('78% of your planned work slips past its day');
    expect(text).toContain('18 of 23 planned tasks');
    expect(text).toContain('It is easy to plan for a fuller day');
    expect(text).toContain('Try this');
    expect(text).toContain('Give tomorrow’s most important task');
    expect(text).toContain('Too little data yet: Estimating.');
    expect(text).toContain('We have seen this on 23 planned tasks over 90 days');

    // No author names, years or reference list are shown.
    expect(text).not.toMatch(/Kahneman|Zeigarnik|Leroy|Gollwitzer|\b(19|20)\d{2}\b/);
    expect(text).not.toMatch(/references/i);
    expect(text).toContain('How this is worked out');
    expect(text).toContain('How each measure is computed');
    expect(text).toContain('Meetings, focus blocks and task switching');

    const details = container.querySelector('details.wh-help') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
  });

  it('shows a calm empty state and no findings for a thin account', () => {
    const { container } = render(
      <WorkHabitsReport report={{ ...REPORT, findings: [], omitted: REPORT.omitted }} />
    );
    expect(container.textContent).toContain('Too little data yet.');
    expect(container.querySelector('.wh-card')).toBeNull();
  });
});
