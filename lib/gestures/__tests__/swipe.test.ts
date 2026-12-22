import { describe, expect, it } from 'vitest';
import {
  beginSwipeLock,
  finishCalendarSwipe,
  resolveSwipe,
  updateSwipeLock,
} from '../swipe';

describe('resolveSwipe', () => {
  it('maps left and right horizontal swipes', () => {
    expect(resolveSwipe(-80, 4)).toBe('left');
    expect(resolveSwipe(80, -4)).toBe('right');
  });

  it('maps up and down vertical swipes', () => {
    expect(resolveSwipe(3, -80)).toBe('up');
    expect(resolveSwipe(-3, 80)).toBe('down');
  });

  it('ignores short taps and diagonal movement', () => {
    expect(resolveSwipe(20, 3)).toBeNull();
    expect(resolveSwipe(70, 65)).toBeNull();
    expect(resolveSwipe(0, 0)).toBeNull();
  });
});

describe('calendar swipe direction lock', () => {
  it('changes the day only on a clear horizontal swipe', () => {
    const left = updateSwipeLock(beginSwipeLock(200, 300), 190, 302);
    expect(finishCalendarSwipe(left, 110, 304)).toBe('left');

    const right = updateSwipeLock(beginSwipeLock(200, 300), 212, 299);
    expect(finishCalendarSwipe(right, 290, 302)).toBe('right');
  });

  it('ignores a vertical drag and locks it to scrolling for the whole touch', () => {
    let lock = updateSwipeLock(beginSwipeLock(200, 300), 202, 330);
    expect(lock.axis).toBe('vertical');
    lock = updateSwipeLock(lock, 320, 340);
    expect(lock.axis).toBe('vertical');
    expect(finishCalendarSwipe(lock, 320, 340)).toBeNull();
  });

  it('ignores a diagonal drag that starts mostly vertical', () => {
    const lock = updateSwipeLock(beginSwipeLock(200, 300), 214, 325);
    expect(lock.axis).toBe('vertical');
    expect(finishCalendarSwipe(lock, 320, 330)).toBeNull();
  });

  it('ignores short horizontal taps and never returns up or down', () => {
    const short = updateSwipeLock(beginSwipeLock(200, 300), 220, 301);
    expect(finishCalendarSwipe(short, 220, 301)).toBeNull();
    const down = updateSwipeLock(beginSwipeLock(200, 300), 201, 340);
    expect(finishCalendarSwipe(down, 201, 400)).toBeNull();
  });
});
