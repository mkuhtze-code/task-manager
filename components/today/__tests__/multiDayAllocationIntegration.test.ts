import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Multi-day allocation integration contract', () => {
  const today = readFileSync(join(process.cwd(), 'components/today/TodayPage.tsx'), 'utf8');
  const selectedDay = readFileSync(join(process.cwd(), 'components/today/SelectedDayView.tsx'), 'utf8');

  it('uses one shared horizon to decide which open tasks belong on Today', () => {
    expect(today).toContain('buildMultiDayAllocation({');
    expect(today).toContain('const dayVisibleTasks = visibleTasks.filter((task) => todayAssignedIds.has(task.id))');
    expect(today).toContain('...futurePlanningDays');
    expect(today).toContain('futurePlanningUnavailable');
    expect(today).toContain('unavailableReason');
    expect(today).toContain('visibleTasks: dayVisibleTasks.filter((task) => !futureDueIds.has(task.id))');
    expect(today).toContain('futureDueVisibleTasks');
    expect(today).toContain('futureDueIds');
  });

  it('loads future calendar, meeting and Travel commitments before allocation', () => {
    expect(today).toContain('const meetingsPromise');
    expect(today).toContain('const eventsPromise');
    expect(today).toContain('const futureMeetingRows');
    expect(today).toContain('const futureEventRows');
    expect(today).toContain('futureTripDaysPromise');
    expect(today).toContain('futureActivitiesResult');
    expect(today).toContain('deriveTravelDayCommitments(');
    expect(today).toContain('deriveDayTravelProjection({');
  });

  it('projects the same allocation onto future selected dates without persisting placements', () => {
    expect(selectedDay).toContain('buildMultiDayAllocation({');
    expect(selectedDay).toContain('assignment?.date === date');
    expect(selectedDay).toContain('allocation?.days.find((day) => day.date === date)?.plan ?? null');
    expect(selectedDay).toContain('const selectedTasks = future');
    const dayObject = readFileSync(join(process.cwd(), 'lib/today/dayObject.ts'), 'utf8');
    expect(dayObject).toContain("id: 'future_due'");
    expect(selectedDay).not.toContain('.update(');
    expect(selectedDay).not.toContain('.insert(');
  });
});
