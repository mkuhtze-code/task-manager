import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildClusters } from '@/lib/taskIntelligence';
import type { Task } from '@/lib/taskTypes';
import { tasksForRealityCheck } from '@/lib/realityCapture';
import { deriveTodayDayPresentation } from '@/lib/today/dayPresentation';
import { deriveDayObjectSegments, isDayAnchorWorkRow } from '@/lib/today/dayObject';
import { sumRemainingTaskDemand } from '@/lib/today/dayCapacity';
import { deriveTodayCapacityProgress } from '@/lib/todayCapacityPresentation';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const TODAY = '2026-11-26';

function committedTask(
  id: string,
  estimate_mins: number,
  time_role: 'event' | 'act',
  intended_time: string | null,
  grounded = false,
): Task {
  return {
    id,
    text: id,
    status: 'pending',
    estimate_mins,
    time_role,
    intended_time,
    surface_date: TODAY,
    due_date: null,
    logged_mins: 0,
    job_id: grounded ? 'job-grounded' : null,
    location_text: grounded ? 'Mellons Bay' : null,
  } as unknown as Task;
}

describe('Day intelligence product path', () => {
  it('projects the same committed items into the board, capacity face and Reality Check selectors', () => {
    const tasks = [
      committedTask('day-anchor', 480, 'event', null),
      committedTask('morning-call', 45, 'act', '09:00'),
      committedTask('midday-email', 45, 'act', '12:00'),
      committedTask('afternoon-invoice', 45, 'act', '15:00'),
      committedTask('flexible-job-work', 30, 'act', null, true),
    ];

    // This is the exact demand selector used by TodayPage.
    const demand = sumRemainingTaskDemand(tasks, (task) => task.estimate_mins);
    expect(demand).toBe(645);

    // This is the same presentation selector passed to TodayHeader on mobile and desktop.
    const day = deriveTodayDayPresentation({
      ordered: tasks,
      history: [],
      clusters: buildClusters([]),
      now: new Date(2026, 10, 26, 8, 0),
      isWorkDay: true,
      overloaded: demand > 480,
      remainingTaskMins: demand,
      plannedTaskMins: demand,
      liveDayFitsIds: ['morning-call', 'midday-email', 'afternoon-invoice'],
      openVisible: tasks,
      usableMins: 480,
      remainingWorkMins: demand,
      fixedMins: 0,
      minutesLeftToday: 480,
      routeDriveMins: 0,
      travelMins: 0,
      activeCommitments: [],
      workStartMinutes: 480,
      workEndMinutes: 960,
    });
    expect(day.dayDepth).toMatchObject({ plannedTaskMins: 645, committedMins: 645, usableMins: 480 });

    const dial = deriveTodayCapacityProgress({
      usableMins: day.dayDepth?.usableMins,
      plannedTaskMins: day.dayDepth?.plannedTaskMins,
      fixedMins: day.dayDepth?.fixedMins,
      travelMins: day.dayDepth?.travelMins,
      committedMins: day.dayDepth?.committedMins,
    });
    expect(dial).toMatchObject({ committedMins: 645, usableMins: 480, progress01: 1 });

    // These are the selectors used by TodayPeriodBoard for its distinct day-anchor lane
    // and its clocked period homes.
    const anchors = tasks.filter((task) => isDayAnchorWorkRow({ task, remainingForThis: task.estimate_mins }));
    const periodRows = tasks.filter((task) => !isDayAnchorWorkRow({ task, remainingForThis: task.estimate_mins }))
      .map((task) => ({ task, remainingForThis: task.estimate_mins }));
    const segments = deriveDayObjectSegments(periodRows, [], 0, undefined, TODAY);
    expect(anchors.map((task) => task.id)).toEqual(['day-anchor']);
    expect(segments.find((segment) => segment.id === 'morning')?.rows.map((row) => row.task.id)).toContain('morning-call');
    expect(segments.find((segment) => segment.id === 'midday')?.rows.map((row) => row.task.id)).toContain('midday-email');
    expect(segments.find((segment) => segment.id === 'afternoon')?.rows.map((row) => row.task.id)).toContain('afternoon-invoice');
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((row) => row.task.id)).toContain('flexible-job-work');
    expect(segments.some((segment) => segment.id === 'flexible')).toBe(false);

    // This is the exact selector supplied to RealityCheckSheet by TodayPage.
    expect(tasksForRealityCheck(tasks, TODAY).map((task) => task.id)).toEqual(tasks.map((task) => task.id));
  });

  it('does not render prior-day clock placement on Today or in task details', () => {
    const dayObject = read('lib/today/dayObject.ts');
    const board = read('components/today/TodayPeriodBoard.tsx');
    expect(dayObject).toContain('surfaceDate < viewedDate');
    expect(board).toContain('actionsIntendedTime');
  });

  it('clears date-bound clock times on every carry path', () => {
    const today = read('components/today/TodayPage.tsx');
    const carryBlocks = today.split('const carryPatch: Partial<Task> = {').slice(1);
    expect(carryBlocks).toHaveLength(3);
    for (const block of carryBlocks) {
      expect(block.slice(0, block.indexOf('};'))).toContain('intended_time: null');
    }
  });

  it('keeps the live UI wired to those same selectors instead of parallel display models', () => {
    const today = read('components/today/TodayPage.tsx');
    const capture = read('components/CaptureSheet.tsx');
    const header = read('components/TodayHeader.tsx');
    const instrument = read('components/today/TodayInstrument.tsx');
    const board = read('components/today/TodayPeriodBoard.tsx');

    expect(capture).toContain('DETERMINISTIC BASE');
    expect(capture).toContain('Optional suggestions');
    expect(capture).toContain('void startCaptureProposalEnrichment(normalized)');
    expect(capture).toContain('it cannot become a source of actions or a gate to opening review');
    expect(capture).toContain('decideCaptureGeminiSuggestion');
    expect(capture).toContain('>Accept<');
    expect(capture).toContain('>Ignore<');
    expect(today).toContain('sumRemainingTaskDemand(ordered, effectiveRemainingForTask, todayStr)');
    expect(today).toContain('plannedTaskMins: remainingTaskMins');
    expect(today).toContain('dayDepth={dayDepth}');
    expect(today).toContain('tasks={tasksForRealityCheck(tasks)}');
    expect(header).toContain('committedMins: depth?.committedMins');
    expect(header).toContain('capacityProgress01={capacityProgress?.progress01 ?? null}');
    expect(instrument).toContain('Committed');
    expect(instrument).toContain('fmtMins(Math.max(remainingWorkMins, 0))');
    expect(board).toContain('isDayAnchorWorkRow');
    expect(board).toContain('deriveDayObjectSegments');
    expect(board).toContain('today-period-board__all-day-work');
    expect(board).toContain('placementSegments');
    expect(board).toContain('Work Dokkit couldn’t place');
    expect(board).toContain('data-placement="exceptions"');
    expect(board).toContain('data-reason={segment.id}');
  });
});
