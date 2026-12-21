/**
 * Dokkit surface mode.
 *
 * Handheld:
 *   < 960px wide, or shorter than 560px (a phone in landscape)
 *
 * Compact desktop:
 *   960px–1279px wide and at least 560px tall
 *
 * Full desktop:
 *   1280px+ wide and at least 560px tall
 *
 * The surface preference is presentation only.
 * It must never change Dokkit's underlying capabilities or data model.
 */

export type SurfacePreference = 'auto' | 'handheld' | 'desktop';
export type SurfaceMode = 'handheld' | 'desktop';

export const SURFACE_PREF_KEY = 'dokkit-surface-mode';

/**
 * Width at which Dokkit begins using the desktop presentation.
 *
 * 900px was too aggressive: it allowed "desktop" to appear in
 * genuinely cramped layouts.
 */
export const DESKTOP_MIN_WIDTH_PX = 960;

/**
 * Minimum height for the desktop shell. A phone rotated to landscape is wide
 * but short; it keeps the handheld shell and gets the two-pane landscape
 * layout instead of a crushed desktop rail.
 */
export const DESKTOP_MIN_HEIGHT_PX = 560;

export const DESKTOP_VIEWPORT_QUERY =
  `(min-width: ${DESKTOP_MIN_WIDTH_PX}px) and (min-height: ${DESKTOP_MIN_HEIGHT_PX}px)`;

export function readSurfacePreference(): SurfacePreference {
  if (typeof window === 'undefined') return 'auto';

  try {
    const raw = localStorage.getItem(SURFACE_PREF_KEY);

    if (
      raw === 'handheld' ||
      raw === 'desktop' ||
      raw === 'auto'
    ) {
      return raw;
    }
  } catch {
    // Private mode / blocked storage.
  }

  return 'auto';
}

export function writeSurfacePreference(
  preference: SurfacePreference
): void {
  try {
    localStorage.setItem(SURFACE_PREF_KEY, preference);
  } catch {
    // Ignore storage failures.
  }
}

export function detectWideViewport(): boolean {
  if (typeof window === 'undefined') return false;

  return window.matchMedia(DESKTOP_VIEWPORT_QUERY).matches;
}

export function resolveSurfaceMode(
  preference: SurfacePreference,
  isWide: boolean
): SurfaceMode {
  if (preference === 'desktop') return 'desktop';
  if (preference === 'handheld') return 'handheld';

  return isWide ? 'desktop' : 'handheld';
}

export function applySurfaceAttribute(
  mode: SurfaceMode
): void {
  if (typeof document === 'undefined') return;

  document.documentElement.setAttribute(
    'data-surface',
    mode
  );
}

export function cycleSurfacePreference(
  current: SurfacePreference
): SurfacePreference {
  if (current === 'auto') return 'desktop';
  if (current === 'desktop') return 'handheld';

  return 'auto';
}

export function surfacePreferenceLabel(
  preference: SurfacePreference
): string {
  switch (preference) {
    case 'auto':
      return 'Auto';

    case 'desktop':
      return 'Desktop';

    case 'handheld':
      return 'Handheld';
  }
}
