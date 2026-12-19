/**
 * Deterministic temporal role classification for capture language.
 *
 * A clock/date mentioned as part of an action (for example, booking a table)
 * is not automatically a calendar commitment. This classifier is advisory
 * metadata only; it never creates calendar events or changes task dates.
 */
import { extractEncounterConditionText } from '@/lib/speech/semantic/conditions';

export type CaptureTimeRole = 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';

const BOOKING_ACTION = /\b(book|booking|reserve|reservation|make a reservation)\b/i;
const ARRIVAL_ACTION = /\b(arrive|arrival|land|landing|reach|check in|check-in)\b/i;
const DEADLINE_LANGUAGE = /\b(due|deadline|by|before|no later than|submit by|finish by|next\s+week)\b/i;
const EVENT_LANGUAGE = /\b(attend|meet|meeting|appointment|interview|class|ceremony|flight|event|starts? at|begins? at)\b|\b(?:go|going|head|heading|drive|driving|travel|travelling|traveling|walk|walking|ride|fly)\s+(?:to|towards)\b/i;
/** "before I go" / "before heading" sequence work, it is not a deadline. */
const SUBORDINATE_SEQUENCE_RE = /\b(?:before|after)\s+(?:i|we|you|he|she|they|heading|going|leaving|arriving|getting|driving|walking|travelling|traveling|starting|finishing)\b[\s\S]*$/i;
const ACTION_LANGUAGE = /\b(call|email|text|send|write|prepare|finish|complete|buy|get|make|schedule|arrange|book|reserve|pay|submit|check|review|fix|repair|replace|install|service|build|invoice|pick up|drop off|collect|fetch|grab|deliver|order|purchase|ask|remind)\b/i;

/**
 * Classify the user's intended temporal relationship without treating every
 * explicit time as a busy block. Booking verbs take precedence over the
 * booked event's time, so "book a table for Friday at 7pm" is an act.
 */
export function classifyCaptureTimeRole(text: string): CaptureTimeRole {
  const value = text.trim();
  if (!value) return 'unknown';

  if (extractEncounterConditionText(value)) return 'conditional';
  if (BOOKING_ACTION.test(value)) return 'act';
  if (ARRIVAL_ACTION.test(value)) return 'arrival';
  const deadlineText = value.replace(SUBORDINATE_SEQUENCE_RE, ' ').trim();
  if (DEADLINE_LANGUAGE.test(deadlineText)) return 'deadline';
  if (EVENT_LANGUAGE.test(value)) return 'event';
  if (ACTION_LANGUAGE.test(value)) return 'act';

  return 'unknown';
}

/** True when the clock/date describes the booked thing, not the booking action. */
export function isBookingForEvent(text: string): boolean {
  return /\b(book|reserve|reservation|make a reservation)\b/i.test(text) && /\b(for|at|on)\b/i.test(text);
}
