// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PHONE_LANDSCAPE_QUERY,
  isPhoneLandscapeShape,
  usePhoneLandscape,
} from '@/hooks/usePhoneLandscape';

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

function setViewport(width: number, height: number, mediaMatches = false) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
  const mediaQuery = {
    matches: mediaMatches,
    media: PHONE_LANDSCAPE_QUERY,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(() => mediaQuery),
  });
  return mediaQuery;
}

afterEach(() => {
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  if (originalInnerWidth) Object.defineProperty(window, 'innerWidth', originalInnerWidth);
  if (originalInnerHeight) Object.defineProperty(window, 'innerHeight', originalInnerHeight);
  vi.restoreAllMocks();
});

describe('phone landscape viewport shape', () => {
  it('uses an orientation query, a min-aspect-ratio fallback and a width breakpoint', () => {
    expect(PHONE_LANDSCAPE_QUERY).toContain('(orientation: landscape)');
    expect(PHONE_LANDSCAPE_QUERY).toContain('(min-aspect-ratio: 4/3)');
    expect(PHONE_LANDSCAPE_QUERY).toContain('(min-width: 600px)');
  });

  it('accepts wide short viewports and rejects portrait or tall viewports', () => {
    expect(isPhoneLandscapeShape(844, 390)).toBe(true);
    expect(isPhoneLandscapeShape(915, 412)).toBe(true);
    expect(isPhoneLandscapeShape(932, 430)).toBe(true);
    expect(isPhoneLandscapeShape(740, 360)).toBe(true);
    expect(isPhoneLandscapeShape(390, 844)).toBe(false);
    expect(isPhoneLandscapeShape(844, 560)).toBe(false);
    expect(isPhoneLandscapeShape(568, 320)).toBe(false);
    expect(isPhoneLandscapeShape(1024, 768)).toBe(false);
  });

  it('shows the landscape layout on a wide short viewport even when rotation media does not match', () => {
    setViewport(844, 390, false);
    const { result } = renderHook(() => usePhoneLandscape());
    expect(result.current.isPhoneLandscape).toBe(true);
  });

  it('keeps the portrait layout on a tall phone viewport', () => {
    setViewport(390, 844, false);
    const { result } = renderHook(() => usePhoneLandscape());
    expect(result.current.isPhoneLandscape).toBe(false);
  });

  it('updates on resize without an orientationchange event', () => {
    setViewport(390, 844, false);
    const { result } = renderHook(() => usePhoneLandscape());
    expect(result.current.isPhoneLandscape).toBe(false);

    act(() => {
      setViewport(844, 390, false);
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.isPhoneLandscape).toBe(true);

    act(() => {
      setViewport(390, 844, false);
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.isPhoneLandscape).toBe(false);
  });

  it('keeps the CSS landscape fallback in step and clears the stale manifest cache', () => {
    const css = readFileSync('app/surfaces.css', 'utf8');
    const fallback = '(min-aspect-ratio: 4/3) and (max-height: 520px) and (min-width: 600px)';
    expect(css.split(fallback).length - 1).toBeGreaterThanOrEqual(2);
    expect(css).not.toContain('orientation: portrait');

    const sw = readFileSync('public/sw.js', 'utf8');
    expect(sw).toContain("req.destination === 'manifest'");
    expect(sw).not.toContain('dokkit-v11');

    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as Record<string, unknown>;
    expect(manifest.orientation).toBeUndefined();

    const androidManifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
    expect(androidManifest).not.toMatch(/screenOrientation\s*=\s*"portrait"/);
  });
});
