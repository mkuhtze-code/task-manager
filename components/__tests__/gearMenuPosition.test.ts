import { describe, expect, it } from 'vitest';
import { computeGearMenuPosition } from '@/components/GearMenu';

const phone = { left: 0, top: 0, width: 360, height: 800 };

describe('gear menu placement', () => {
  it('keeps a left-edge trigger menu inside the screen', () => {
    const position = computeGearMenuPosition({
      trigger: { left: 12, right: 56, top: 120, bottom: 164 },
      viewport: phone,
      menuWidth: 248,
      menuHeight: 260,
    });

    expect(position).toEqual({ top: 172, left: 8, maxHeight: 260 });
  });

  it('keeps a bottom-right trigger menu inside the screen above the trigger', () => {
    const position = computeGearMenuPosition({
      trigger: { left: 304, right: 348, top: 728, bottom: 772 },
      viewport: phone,
      menuWidth: 248,
      menuHeight: 260,
    });

    expect(position.left).toBe(100);
    expect(position.top).toBe(460);
    expect(position.top + position.maxHeight).toBeLessThanOrEqual(792);
  });

  it('clamps the menu width and height when the screen is small', () => {
    const position = computeGearMenuPosition({
      trigger: { left: 20, right: 64, top: 280, bottom: 324 },
      viewport: { left: 0, top: 0, width: 240, height: 360 },
      menuWidth: 248,
      menuHeight: 320,
    });

    expect(position.left).toBe(8);
    expect(position.maxHeight).toBeLessThanOrEqual(344);
    expect(position.top).toBeGreaterThanOrEqual(8);
    expect(position.top + position.maxHeight).toBeLessThanOrEqual(352);
  });
});
