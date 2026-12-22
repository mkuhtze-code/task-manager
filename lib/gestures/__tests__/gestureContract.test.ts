import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('gesture contract', () => {
  it('removes swipe between top-level screens; tabs change screens', () => {
    const chrome = read('components/AppChrome.tsx');
    expect(chrome).not.toContain('SURFACE_PATHS');
    expect(chrome).not.toContain('onTouchStart');
    expect(chrome).not.toContain('spineIndexForPath');
    expect(chrome).toContain('Tabs in the dock change screens');
  });

  it('calendar swipes left/right by a day and never changes the period on a vertical drag', () => {
    const page = read('app/calendar/page.tsx');
    expect(page).toContain('data-calendar-swipe="true"');
    expect(page).toContain('onCalendarTouchStart');
    expect(page).toContain('onCalendarTouchMove');
    expect(page).toContain('beginSwipeLock');
    expect(page).toContain('updateSwipeLock');
    expect(page).toContain('finishCalendarSwipe');
    expect(page).toContain('addDays(anchor, 1)');
    expect(page).toContain('addDays(anchor, -1)');
    expect(page).not.toContain('addDays(anchor, 7)');
    expect(page).not.toContain('addDays(anchor, -7)');
    // Non-gesture alternatives stay on screen.
    expect(page).toContain('calendar-day-rail');
    expect(page).toContain('aria-label={`Previous ${view}`}');
    expect(page).toContain('aria-label={`Next ${view}`}');
    expect(page).toContain('onCalendarTouchEnd');
  });

  it('calendar block moves only after a long hold, with a keyboard alternative', () => {
    const views = read('components/calendar/CalendarViews.tsx');
    expect(views).toContain('LONG_PRESS_MS');
    expect(views).toContain('drag.held');
    expect(views).toContain('Hold, then drag up or down');
    expect(views).toContain('aria-keyshortcuts');
    expect(views).toContain("event.key === 'ArrowUp'");
  });

  it('task row swipe and long hold open Done and Tomorrow quick actions', () => {
    const board = read('components/today/TodayPeriodBoard.tsx');
    expect(board).toContain('resolveSwipe');
    expect(board).toContain('LONG_PRESS_MS');
    expect(board).toContain("label: 'Done'");
    expect(board).toContain("label: 'Tomorrow'");
    expect(board).toContain("quick-action-done");
    expect(board).toContain("quick-action-tomorrow");
    // Tap sheet keeps the same two actions without a gesture.
    expect(board).toContain('Mark as done');
    expect(board).toContain('onCarry(actions.id)');
  });

  it('job long hold opens quick actions while the normal row link stays', () => {
    const row = read('components/jobs/JobRow.tsx');
    expect(row).toContain('LONG_PRESS_MS');
    expect(row).toContain('QuickActions');
    expect(row).toContain("label: 'Open job'");
    expect(row).toContain("href: '/jobs/' + p.id");
  });
});
