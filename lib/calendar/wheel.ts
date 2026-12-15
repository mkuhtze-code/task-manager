import { addDays, dateKey, parseDateKey } from './grid';

/** A wheel notch or trackpad gesture must pass this distance to count as one step. */
export const WHEEL_STEP_THRESHOLD = 24;

/** One wheel step moves a whole week; ignore trailing momentum for this long. */
export const WHEEL_STEP_COOLDOWN_MS = 260;

/** Use the dominant wheel axis so a horizontal trackpad swipe also steps weeks. */
export function wheelStepDelta(deltaX: number, deltaY: number): number {
  return Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
}

/** Wheel steps always move seven days, never one. */
export function wheelStepAnchorKey(anchorKey: string, direction: 1 | -1): string {
  return dateKey(addDays(parseDateKey(anchorKey), direction * 7));
}
