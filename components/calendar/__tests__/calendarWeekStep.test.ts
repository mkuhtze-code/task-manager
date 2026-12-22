import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WHEEL_STEP_COOLDOWN_MS,
  WHEEL_STEP_THRESHOLD,
  wheelStepAnchorKey,
  wheelStepDelta,
} from '@/lib/calendar/wheel';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('calendar wheel moves a whole week', () => {
  it('moves the anchor by seven days in either direction', () => {
    expect(wheelStepAnchorKey('2026-03-02', 1)).toBe('2026-03-09');
    expect(wheelStepAnchorKey('2026-03-02', -1)).toBe('2026-02-23');
    expect(wheelStepAnchorKey('2026-03-31', 1)).toBe('2026-04-07');
  });

  it('uses the dominant wheel axis and a step threshold', () => {
    expect(wheelStepDelta(0, 100)).toBe(100);
    expect(wheelStepDelta(0, -40)).toBe(-40);
    expect(wheelStepDelta(80, 4)).toBe(80);
    expect(WHEEL_STEP_THRESHOLD).toBeGreaterThan(0);
    expect(WHEEL_STEP_COOLDOWN_MS).toBeGreaterThan(0);
  });

  it('wires one wheel step to a week and keeps touch swipes and buttons', () => {
    const page = read('app/calendar/page.tsx');
    expect(page).toContain("stage.addEventListener('wheel', onWheel, { passive: false })");
    expect(page).toContain('wheelStepAnchorKey(anchorKeyRef.current, direction)');
    expect(page).toContain('event.preventDefault()');
    expect(page).toContain('WHEEL_STEP_THRESHOLD');
    expect(page).toContain('WHEEL_STEP_COOLDOWN_MS');

    // Touch changes a day only on a clear horizontal swipe. Vertical drags scroll.
    expect(page).toContain('data-calendar-swipe="true"');
    expect(page).toContain('onCalendarTouchStart');
    expect(page).toContain('onCalendarTouchMove');
    expect(page).toContain('onCalendarTouchEnd');
    expect(page).toContain('beginSwipeLock');
    expect(page).toContain('updateSwipeLock');
    expect(page).toContain('finishCalendarSwipe');
    expect(page).toContain('addDays(anchor, 1)');
    expect(page).toContain('addDays(anchor, -1)');
    expect(page).not.toContain('addDays(anchor, 7)');
    expect(page).not.toContain('addDays(anchor, -7)');

    // Buttons stay available for the same moves.
    expect(page).toContain('aria-label={`Previous ${view}`}');
    expect(page).toContain('aria-label={`Next ${view}`}');
    expect(page).toContain('onClick={() => go(-1)}');
    expect(page).toContain('onClick={() => go(1)}');
  });
});
