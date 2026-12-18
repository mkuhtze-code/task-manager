'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';

import {
  applySurfaceAttribute,
  detectWideViewport,
  readSurfacePreference,
  resolveSurfaceMode,
  writeSurfacePreference,
  DESKTOP_MIN_WIDTH_PX,
  type SurfaceMode,
  type SurfacePreference,
} from '@/lib/surfaceMode';

// Resolve the viewport before the browser paints so the first frame is already
// the right shell. The server has no viewport, so state still starts at the
// same mobile-safe default for hydration, then the layout effect corrects it
// in the same commit as hydration.
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useSurfaceMode(): {
  mode: SurfaceMode;
  preference: SurfacePreference;
  isDesktop: boolean;
  setPreference: (preference: SurfacePreference) => void;
} {
  const [preference, setPreferenceState] =
    useState<SurfacePreference>('auto');

  const [isWide, setIsWide] = useState(false);
  const [ready, setReady] = useState(false);

  useIsomorphicLayoutEffect(() => {
    const storedPreference = readSurfacePreference();
    const wide = detectWideViewport();

    setPreferenceState(storedPreference);
    setIsWide(wide);

    const initialMode = resolveSurfaceMode(
      storedPreference,
      wide
    );

    applySurfaceAttribute(initialMode);
    setReady(true);

    const mediaQuery = window.matchMedia(
      `(min-width: ${DESKTOP_MIN_WIDTH_PX}px)`
    );

    function handleViewportChange(
      event: MediaQueryListEvent
    ) {
      setIsWide(event.matches);
    }

    mediaQuery.addEventListener(
      'change',
      handleViewportChange
    );

    return () => {
      mediaQuery.removeEventListener(
        'change',
        handleViewportChange
      );
    };
  }, []);

  const mode = resolveSurfaceMode(
    preference,
    isWide
  );

  useEffect(() => {
    if (!ready) return;

    applySurfaceAttribute(mode);
  }, [mode, ready]);

  const setPreference = useCallback(
    (nextPreference: SurfacePreference) => {
      writeSurfacePreference(nextPreference);
      setPreferenceState(nextPreference);
    },
    []
  );

  return {
    mode,
    preference,
    isDesktop: mode === 'desktop',
    setPreference,
  };
}
