export type SwipeDirection = 'left' | 'right' | 'up' | 'down';
export type SwipeAxis = 'horizontal' | 'vertical';

export const LONG_PRESS_MS = 450;
export const SWIPE_LOCK_DISTANCE = 10;
export const SWIPE_AXIS_RATIO = 1.25;

export type SwipeLock = {
  startX: number;
  startY: number;
  axis: SwipeAxis | null;
};

type SwipeLockOptions = {
  lockDistance?: number;
  axisRatio?: number;
};

type CalendarSwipeOptions = {
  minDistance?: number;
  axisRatio?: number;
};

/**
 * Start a touch gesture with no axis yet. The first clear movement locks the
 * touch to horizontal or vertical for the rest of the gesture.
 */
export function beginSwipeLock(startX: number, startY: number): SwipeLock {
  return { startX, startY, axis: null };
}

/**
 * Lock the gesture once it moves far enough. Only a clearly horizontal start
 * becomes a period swipe. A mostly vertical start, including a diagonal one,
 * locks to vertical scroll and ignores any later horizontal movement.
 */
export function updateSwipeLock(
  lock: SwipeLock,
  x: number,
  y: number,
  { lockDistance = SWIPE_LOCK_DISTANCE, axisRatio = SWIPE_AXIS_RATIO }: SwipeLockOptions = {}
): SwipeLock {
  if (lock.axis) return lock;
  const dx = x - lock.startX;
  const dy = y - lock.startY;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < lockDistance) return lock;
  const axis: SwipeAxis = ax >= ay * axisRatio ? 'horizontal' : 'vertical';
  return { ...lock, axis };
}

/**
 * Resolve a finished calendar touch. Only a locked horizontal swipe changes
 * the period. Vertical and diagonal drags always return null so the page can
 * scroll.
 */
export function finishCalendarSwipe(
  lock: SwipeLock,
  x: number,
  y: number,
  { minDistance = 52, axisRatio = SWIPE_AXIS_RATIO }: CalendarSwipeOptions = {}
): 'left' | 'right' | null {
  if (lock.axis !== 'horizontal') return null;
  const dx = x - lock.startX;
  const dy = y - lock.startY;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < minDistance) return null;
  if (ax < ay * axisRatio) return null;
  return dx < 0 ? 'left' : 'right';
}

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
