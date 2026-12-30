/**
 * Last-known day context for Today, kept on this device only.
 *
 * Tasks already have their own offline cache. This snapshot adds the rest of
 * the first screen — today's meetings, calendar commitments, job names, work
 * hours and subtasks — so a warm open paints the complete day, then refreshes
 * behind it. Server reads still own auth and row-level security.
 */

import type { Job } from '@/lib/jobTypes';
import type { Meeting } from '@/lib/meetingTypes';
import type { Subtask } from '@/lib/taskTypes';

export type TodayCalendarEvent = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
};

export type TodayDaySnapshot = {
  savedAt: number;
  meetings: Meeting[];
  calendarEvents: TodayCalendarEvent[];
  jobs: Job[];
  subtasksByTask: Record<string, Subtask[]>;
  settings: {
    workStart: string;
    workEnd: string;
    workEndConfigured: boolean;
    workDays: number[];
    sortMode: string;
    todayFitEodPolicy: 'allow_start_carry' | 'strict_finish';
    homeLocation: string;
    homeCoords: { lat: number; lng: number } | null;
    workLocation: string;
    workCoords: { lat: number; lng: number } | null;
  } | null;
};

const PREFIX = 'dokkit.today-day.v1';

export function todayDayCacheKey(userId: string): string {
  return `${PREFIX}:${userId}`;
}

export function readTodayDayCache(userId: string | null | undefined): TodayDaySnapshot | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(todayDayCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TodayDaySnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      savedAt: Number(parsed.savedAt) || 0,
      meetings: Array.isArray(parsed.meetings) ? (parsed.meetings as Meeting[]) : [],
      calendarEvents: Array.isArray(parsed.calendarEvents)
        ? (parsed.calendarEvents as TodayCalendarEvent[])
        : [],
      jobs: Array.isArray(parsed.jobs) ? (parsed.jobs as Job[]) : [],
      subtasksByTask:
        parsed.subtasksByTask && typeof parsed.subtasksByTask === 'object'
          ? (parsed.subtasksByTask as Record<string, Subtask[]>)
          : {},
      settings:
        parsed.settings && typeof parsed.settings === 'object'
          ? parsed.settings
          : null,
    };
  } catch {
    return null;
  }
}

export function writeTodayDayCache(
  userId: string | null | undefined,
  data: Omit<TodayDaySnapshot, 'savedAt'>
): number | null {
  if (!userId || typeof window === 'undefined') return null;
  const savedAt = Date.now();
  try {
    window.localStorage.setItem(
      todayDayCacheKey(userId),
      JSON.stringify({ savedAt, ...data } satisfies TodayDaySnapshot)
    );
    return savedAt;
  } catch {
    // Device storage can be full or blocked. Today still works from network.
    return null;
  }
}

export function clearTodayDayCacheForTests(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // storage unavailable
  }
}
