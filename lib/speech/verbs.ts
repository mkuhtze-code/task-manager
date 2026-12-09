/**
 * Canonical action lexicon for capture and engine action detection.
 *
 * One source for the verbs that may start or carry an action. Role-specific
 * subsets (communication, delivery, movement, pickup) stay in their parsers
 * because they describe argument roles, not vocabulary.
 *
 * This is lexical evidence only. It does not authorise a task.
 */

export const ACTION_VERBS = [
  // Communication
  'call', 'ring', 'phone', 'email', 'text', 'message', 'contact', 'ask',
  'tell', 'confirm', 'check', 'inspect', 'chase', 'follow up', 'reply',
  'respond', 'remind',
  // Work and office
  'fix', 'repair', 'send', 'write', 'book', 'pay', 'finish', 'review',
  'meet', 'visit', 'order', 'clean', 'install', 'remove', 'replace',
  'schedule',
  'update', 'change', 'measure', 'create', 'draft', 'prepare', 'print',
  'invoice', 'quote', 'submit', 'photograph', 'complete', 'mark', 'push',
  'postpone', 'cancel', 'delete', 'note', 'move', 'service', 'serviced',
  'sort', 'arrange', 'reschedule', 'renew', 'refill', 'reserve',
  'find', 'shorten', 'compare', 'save', 'record', 'back up', 'put', 'use',
  'add', 'run', 'export', 'reconcile', 'patch', 'restart', 'request',
  'copy', 'decide', 'recommend', 'list', 'notify',
  // Errands and movement
  'pick up', 'pickup', 'pick', 'grab', 'collect', 'fetch', 'get', 'buy', 'purchase',
  'drop off', 'dropoff', 'drop', 'deliver', 'take', 'leave', 'return',
  'stop', 'stopping', 'arrive', 'arriving',
  'go', 'going', 'head', 'heading', 'drive', 'driving', 'walk',
  'travel', 'travelling', 'traveling',
  'attend', 'attending',
] as const;

/** Regex source without the outer group; safe to embed in a larger pattern. */
export const ACTION_VERB_SOURCE_INNER = ACTION_VERBS
  .map((verb) => verb.replace(/ /g, '\\s+'))
  .join('|');

/** Regex source with one capturing outer group (the matched verb). */
export const ACTION_VERB_SOURCE = `(${ACTION_VERB_SOURCE_INNER})`;

/** Matches an action verb anywhere in a clause. Stateless (no `g` flag). */
export const ACTION_VERB_RE = new RegExp(`\\b${ACTION_VERB_SOURCE}\\b`, 'i');

/** Matches an action verb at the start of a clause. */
export const ACTION_LEAD_RE = new RegExp(`^${ACTION_VERB_SOURCE}\\b`, 'i');

/** Build a fresh regex when a caller needs its own `g` state. */
export function actionVerbRegex(flags = 'i'): RegExp {
  return new RegExp(`\\b${ACTION_VERB_SOURCE}\\b`, flags);
}

export { ACTION_LEAD_RE as startsWithActionVerb };
