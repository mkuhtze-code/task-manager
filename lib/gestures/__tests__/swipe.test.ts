import { describe, expect, it } from 'vitest';
import { resolveSwipe } from '../swipe';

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
