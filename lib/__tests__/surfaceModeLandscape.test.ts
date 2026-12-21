import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DESKTOP_MIN_HEIGHT_PX,
  DESKTOP_MIN_WIDTH_PX,
  detectWideViewport,
} from '@/lib/surfaceMode';

describe('phone landscape shell and rotation', () => {
  it('keeps the handheld shell on a short landscape screen even when wide', () => {
    expect(DESKTOP_MIN_WIDTH_PX).toBe(960);
    expect(DESKTOP_MIN_HEIGHT_PX).toBeGreaterThanOrEqual(520);

    const matchMedia = vi.fn((query: string) => ({
      matches: query.includes('min-height: 560px') ? false : true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    }));
    vi.stubGlobal('window', { matchMedia });
    try {
      expect(detectWideViewport()).toBe(false);
      const query = matchMedia.mock.calls[0][0] as string;
      expect(query).toContain('min-width: 960px');
      expect(query).toContain('min-height: 560px');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not lock the installed web app to portrait', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as Record<string, unknown>;
    expect(manifest.orientation).toBeUndefined();
  });
});
