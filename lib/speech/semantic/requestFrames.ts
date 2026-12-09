/**
 * Request frames that look like questions but are not.
 *
 * "Can you remind me to call Ben?" is how people ask Dokkit to create a task.
 * "Can you remind me whether I called Ben?" is a question about the past.
 * The difference is the complement: `remind me to <action>` versus
 * `remind me whether / if / that`.
 *
 * Keep this narrow. It only covers the polite lead-in plus `remind me to`,
 * so "Can you call Ben?" stays a question and is still clarified.
 */

const POLITE_REMINDER_REQUEST_RE =
  /^\s*(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:also\s+)?remind\s+me\s+to\b/i;

export function isPoliteReminderRequest(text: string): boolean {
  return POLITE_REMINDER_REQUEST_RE.test(text.trim());
}
