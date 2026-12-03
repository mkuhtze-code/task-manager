import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Selected day shared-ledger contract', () => {
  const page = readFileSync(join(process.cwd(), 'components/today/SelectedDayView.tsx'), 'utf8');
  const dayObject = readFileSync(join(process.cwd(), 'lib/today/dayObject.ts'), 'utf8');
  const travelProjection = readFileSync(join(process.cwd(), 'lib/today/travelDayCommitments.ts'), 'utf8');
  const header = readFileSync(join(process.cwd(), 'components/TodayHeader.tsx'), 'utf8');

  it('uses the same day segmentation model as the live Today ledger', () => {
    expect(page).toContain('deriveDayObjectSegments(taskRows, dayCommitments, 0, livePlan ?? undefined, date)');
    expect(page).toContain('DAY_SEGMENTS.filter((segment) => segment.id !== \'overnight\')');
    expect(page).toContain('selected-day-period');
    expect(page).toContain('selected-day-view-summary');
    expect(page).not.toContain('selected-day-view-heading');
    expect(page).not.toContain('selected-day-view-list\n        {items.map');
  });

  it('plans future assigned work but preserves past completion evidence', () => {
    expect(page).toContain('buildLiveDayPlan({');
    expect(page).toContain('const future = date > localDateStr(new Date())');
    expect(page).toContain('const livePlan = future && isWorkDay && openTasks.length');
    expect(page).toContain('completed_at.gte.');
    expect(page).toContain('localDateStr(new Date(task.completed_at)) === date');
    expect(page).toContain("'Completed later'");
    expect(page).toContain("'Completion date not recorded'");
    expect(page).toContain('date <= localDateStr(new Date())');
    expect(page).toContain('Not placed ·');
  });

  it('projects Travel into the same ledger without inventing flexible-stop times', () => {
    expect(page).toContain('deriveTravelDayCommitments(');
    expect(page).toContain('includeCompleted: date < localDateStr(new Date())');
    expect(travelProjection).toContain('scheduled: start !== null');
    expect(travelProjection).toContain("stop.status !== 'done' && start && end");
    expect(dayObject).toContain("commitment.kind === 'travel' && commitment.scheduled === true");
    expect(travelProjection).toContain("stop.presence !== 'all_day' && stop.presence !== 'work_hours'");
    expect(header).toContain('.filter((c) => !c.all_day && c.scheduled !== false)');
  });
});
