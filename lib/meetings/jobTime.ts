/**
 * Job time after a commitment.
 *
 * The answer is the only source of actual time. The booked length is offered as
 * a default, never written as actual. One record owns one time task, found by
 * the record id and a provenance marker, so a correction updates the same row.
 */

const MARKER_PREFIX = 'meeting-time:';

/** Provenance marker for the one task that holds a record's actual time. */
export function jobTimeMarker(meetingId: string): string {
  return `${MARKER_PREFIX}${meetingId}`;
}

export function isJobTimeTask(originalInput: unknown, meetingId: string): boolean {
  return typeof originalInput === 'string' && originalInput === jobTimeMarker(meetingId);
}

/**
 * A record can take job time only after the visit is over. A cancelled record
 * takes no time. A record without a length has no known end, so it waits for
 * the done or no-show mark.
 */
export function meetingHasEnded(
  meeting: { status?: string | null; start_time?: string | null; duration_mins?: number | null },
  nowMs: number = Date.now()
): boolean {
  if (meeting.status === 'completed' || meeting.status === 'no_show') return true;
  if (meeting.status === 'cancelled') return false;
  if (!meeting.start_time) return false;
  const duration = meeting.duration_mins;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) return false;
  const start = new Date(meeting.start_time).getTime();
  if (!Number.isFinite(start)) return false;
  return start + duration * 60_000 <= nowMs;
}

/** The one answer the prompt accepts: whole minutes inside one day. */
export function cleanJobTimeMins(value: unknown): number | null {
  const minutes =
    typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes)) return null;
  if (minutes < 1 || minutes > 1440) return null;
  return minutes;
}

/** Read a stored duration back in plain words. */
export function formatJobTimeMins(mins: number): string {
  const total = Math.max(0, Math.round(mins));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}
