import { getTaskReadiness } from './taskReadiness';

export type Task = {
  id: string;
  text: string;
  status: 'pending' | 'active' | 'done';
  source: 'planned' | 'came_up' | 'starter';
  estimate_mins: number;
  logged_mins: number;
  /** Optional persisted fields used by completion and active-timer flows. */
  actual_mins?: number | null;
  /**
   * How actual_mins was obtained. 'lifecycle' means it was inferred from task
   * structure (no timer) and is shown but never trained as a measurement.
   */
  actual_source?: 'measured' | 'lifecycle' | null;
  completed_at?: string | null;
  near_notified?: boolean | null;
  over_notified?: boolean | null;
  last_overdue_ping_at?: string | null;
  started_at: string | null;
  due_today: boolean;
  order_index: number;
  created_at: string;
  // Optional due date (YYYY-MM-DD). Unlike surface_date this never hides a task.
  due_date?: string | null;
  // Date (YYYY-MM-DD) this task should first become visible. Null/past
  // means "visible now" — the existing, unchanged behavior. A future date
  // means the task is a passive reminder: fully hidden from the list,
  // capacity math, and day rail until that date arrives, at which point
  // it just appears like any other task/list item — no notification,
  // no "overdue" state if a day is missed.
  surface_date: string | null;
  // Resolved clock time as 'HH:MM' (e.g. "10:00"), parsed from a unified
  // thought at capture time. Purely additive context — there is no
  // scheduled-time behaviour tied to it in V1; it records the intended time
  // of day so the facet isn't lost. Null when no time was captured.
  intended_time: string | null;
  // Optional location — mirrors activities in Travel. drive_mins_to_next
  // and route_polyline are only meaningful in geo_aware sort mode; each
  // located task carries the leg to whichever located task comes next in
  // the geographic route (the last located task carries the return leg
  // back to the start point).
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  /**
   * Explicit travel intent for geo-aware routing.
   * null = auto (engine decides); true = on route; false = place is context only.
   */
  requires_visit: boolean | null;
  drive_mins_to_next: number;
  route_polyline: string | null;
  // Freeform information the person would write underneath this task on
  // paper. Plain multiline text; never auto-interpreted into subtasks,
  // reminders, or any other structure.
  info: string;
  // Read-only source email evidence for tasks captured from Inbound.
  source_email_subject?: string | null;
  source_email_from?: string | null;
  source_email_received_at?: string | null;
  source_email_summary?: string | null;
  source_email_body?: string | null;
  // Optional Job this task belongs to. Purely additive context — a Job
  // never overrides this task's own scheduling, estimate, location,
  // status or ordering. Null means the task isn't part of a Job.
  job_id: string | null;
  // The user's raw input verbatim, as typed at capture time. Keeps the
  // original thought even when the stored `text` is the trimmed action.
  // Null for tasks not captured through the unified thought flow.
  original_input: string | null;
  /** Deterministic temporal intent captured with the task; null for legacy rows. */
  time_role?: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown' | null;
  /** Human-readable event condition for contextual follow-ups; never a calendar date. */
  trigger_condition?: string | null;
  /** Task this conditional act waits on; null for independent work. */
  depends_on_task_id?: string | null;
  /** Derived at read time: the linked task is done. Never persisted. */
  depends_on_ready?: boolean;
  /** Team offer that delivered this task, when a teammate pushed it. */
  team_offer_id?: string | null;
  /** Set when the receiver accepts the pushed task in Today. */
  team_offer_acknowledged_at?: string | null;
};

/** True while a pushed task is new and still waiting for the receiver to accept. */
export function isPushedTaskWaiting(
  task: { team_offer_id?: string | null; team_offer_acknowledged_at?: string | null } | null | undefined
): boolean {
  return Boolean(task?.team_offer_id && !task.team_offer_acknowledged_at);
}

/**
 * A conditional task waits for its trigger until the task it depends on is
 * done. After that it is ordinary work: it takes capacity and a place.
 */
export function isWaitingForTrigger(
  task: {
    status?: string | null;
    time_role?: string | null;
    depends_on_task_id?: string | null;
    depends_on_ready?: boolean | null;
  } | null | undefined
): boolean {
  return getTaskReadiness(task).waiting;
}

export type Subtask = {
  id: string;
  task_id: string;
  text: string;
  mins: number;
  done: boolean;
};

export type Meeting = {
  id: string;
  text: string;
  duration_mins: number;
  start_time: string | null;
  planned_date?: string | null;
  trip_id?: string | null;
  source: string;
  /** Present when loaded for cross-surface context (desktop connections). */
  job_id?: string | null;
  /** Optional commitment fields loaded by Today for direct revision. */
  kind?: 'appointment' | 'meeting' | 'call' | 'inspection' | 'event' | 'booking' | 'other' | null;
  status?: 'scheduled' | 'tentative' | 'completed' | 'cancelled' | 'no_show' | null;
  location_text?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
  details?: Record<string, string> | null;
  updated_at?: string;
};

export type SortMode = 'capacity_first' | 'due_today_first' | 'manual' | 'oldest_first' | 'newest_first' | 'geo_aware';

// Which surface is rendering the Task. Purely contextual — the underlying
// Task model and behaviour never change, only the presentation language.
// 'today' renders scheduling as "Reminder"; 'job' renders the same control
// as "When".
export type TaskContext = 'today' | 'job';

export type DragState = {
  id: string;
  originalIndex: number;
  currentIndex: number;
  startY: number;
  offsetY: number;
  rowHeight: number;
  orderSnapshot: string[];
};

export const HAS_SIGNED_IN_KEY = 'dokkit-has-signed-in';
// Records the id of the last user for whom /api/account/initialize
// completed successfully on this browser, so returning users skip it.
export const INITIALIZED_FOR_KEY = 'dokkit-initialized-for';
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5];
export const LONG_PRESS_MS = 500;
export const ROW_GAP = 8;

// Same day-label set used on the Preferences page, so onboarding and
// Preferences look and behave identically rather than as two slightly
// different implementations of the same control.
export const DAY_OPTIONS: { label: string; name: string; value: number }[] = [
  { label: 'M', name: 'Monday', value: 1 },
  { label: 'T', name: 'Tuesday', value: 2 },
  { label: 'W', name: 'Wednesday', value: 3 },
  { label: 'T', name: 'Thursday', value: 4 },
  { label: 'F', name: 'Friday', value: 5 },
  { label: 'S', name: 'Saturday', value: 6 },
  { label: 'S', name: 'Sunday', value: 0 },
];
