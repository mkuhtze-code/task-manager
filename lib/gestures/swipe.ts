export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export const LONG_PRESS_MS = 450;

type SwipeOptions = {
  minDistance?: number;
  axisRatio?: number;
};

/**
 * Resolve one pointer/touch gesture into a clear direction.
 * Short taps and diagonal movement return null so scrolling stays natural.
 */
export function resolveSwipe(
  dx: number,
  dy: number,
  { minDistance = 48, axisRatio = 1.25 }: SwipeOptions = {}
): SwipeDirection | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < minDistance) return null;
  if (ax >= ay * axisRatio) return dx < 0 ? 'left' : 'right';
  if (ay >= ax * axisRatio) return dy < 0 ? 'up' : 'down';
  return null;
}
