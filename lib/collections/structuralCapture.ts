/**
 * Structural multi-item capture — wide net, not domain recipes.
 *
 * Detects utterances that are clearly "several related things, optionally
 * under an action, optionally anchored to a place/job" without requiring
 * the user to say "list".
 *
 * Examples that should fire:
 *   "I need to order downpipes, 5 bends, 6 unsent rings and some screws for Munstead"
 *   "get milk, bread and eggs"
 *   "pick up screws, gib and adhesive for Smith Street"
 *
 * Examples that must NOT fire:
 *   "Call John tomorrow"
 *   "Buy a new drill"
 *   "Call John, email Sarah and book the plumber" (each segment is its own task)
 */

import { collapseWhitespace } from './normalize';
import { ACTION_VERB_RE } from '@/lib/speech/verbs';
import { itemsFromText, splitItemEnumeration } from './items';
import type { CollectionItemInput } from './types';

/** Procurement / gather style actions — structural role, not product domains. */
const ACTION_RE =
  /\b(order|buy|get|grab|fetch|collect|source|arrange|organise|organize|bring|take|find|pick\s*up)\b/i;

const LEAD_IN_RE =
  /^(?:(?:ok|okay|hey|please)[,\s]+)?(?:i\s+)?(?:(?:just\s+)?(?:need\s+to|want\s+to|gotta|got\s+to|have\s+to|must|should)\s*[,;:]?\s*(?:(?:um+|uh+|erm+|er+)\b[,;:]?\s*)?)?/i;

/** Trailing place/job anchor: "... for Munstead" / "... at Belgium Rd" */
const TRAILING_ANCHOR_RE =
  /\s+(?:for|at|on)\s+([A-Za-z0-9][\w\s'./-]{0,60})$/i;

/** Segments that look like independent tasks, not list items. */
const TASKISH_SEGMENT =
  /^(?:(?:maybe|perhaps|possibly|i(?:'m| am) wondering(?: whether)?|i wonder(?: whether)?|i think|i might|i may|i could|not sure|unsure|hmm)[,\s]+)?(?:(?:but|and|so)\s+)?(?:i\s+(?:should|need\s+to|have\s+to|must|have\s+got\s+to|want\s+to)\s+)?(?:call|email|text|message|meet|schedule|book|pay|fix|write|send|remind|check|inspect|review|confirm|ask|tell|chase|follow\s+up|go|head|drive|travel|walk|visit|return|deliver|drop\s+off|dropoff|take|order|buy|get|grab|fetch|collect|source|arrange|organise|organize|bring|find|pick\s*up)\b/i;

/**
 * A duration is a task constraint, not an item in a collection.
 * If a comma-separated utterance contains a standalone duration clause
 * ("..., give me 1 hour"), structural list capture must yield to the normal
 * request interpreter so the duration remains attached to the task.
 */
const DURATION_SEGMENT =
  /^(?:give(?:\s+me)?|take|allow|spend|about|around|for)\s+(?:half\s+an?\s+hour|an?\s+half\s+hour|\d+(?:\.\d+)?\s*(?:minutes?|mins?|m|hours?|hrs?|h))\s*$/i;

export type StructuralCapture = {
  title: string;
  items: CollectionItemInput[];
  contextHint: string | null;
  action: string | null;
  reasons: string[];
};

function titleCaseAction(action: string): string {
  const a = collapseWhitespace(action.replace(/\s+/g, ' '));
  if (!a) return 'List';
  return a
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function stripItemDecorators(content: string): string {
  return collapseWhitespace(
    content
      .replace(/^(?:some|a few|a couple of|a bit of|the|a|an)\s+/i, '')
      .replace(/\s+/g, ' ')
  );
}

/**
 * True when the body is an enumeration of related nouns, not a chain of tasks.
 */
function isItemEnumeration(segments: string[]): boolean {
  if (segments.length < 2) return false;
  const taskish = segments.filter((s) => TASKISH_SEGMENT.test(s)).length;
  // If half or more segments look like tasks, this is multi-task not a list
  if (taskish >= Math.ceil(segments.length / 2)) return false;
  // Prefer short noun phrases
  const long = segments.filter((s) => s.split(/\s+/).length > 10).length;
  if (long > 0 && long >= segments.length - 1) return false;
  return true;
}

/**
 * Try to read a structural multi-item capture from natural speech/text.
 * Returns null when evidence is too weak — caller falls through to task create.
 */
export function tryStructuralMultiItemCapture(raw: string): StructuralCapture | null {
  const text = collapseWhitespace(raw);
  if (!text || text.length < 4) return null;

  // A conditional or contrast frame is task semantics, not an item list.
  if (/^\s*(?:if|unless|when|whenever|after|before|once|otherwise|but)\b/i.test(text)) {
    return null;
  }

  // "Get three elbows and one reducer from the supplier" is one purchase
  // task. A source phrase marks an errand, not a list to keep. Require a real
  // source (determiner or name), so "from 50 mm" is not treated as one.
  if (
    (/\bfrom\s+(?:the|a|an|my|our|their|his|her)\b/.test(text) ||
      /\bfrom\s+[A-Z][\p{L}'’-]+\b/u.test(text)) &&
    !/\blists?\b/i.test(text)
  ) {
    return null;
  }

  // Explicit "list" creates are handled elsewhere; this path is for
  // enumeration-shaped utterances that never said the word.
  if (/\b(?:start|create|make|new|open|begin)\b/i.test(text) && /\blists?\b/i.test(text)) {
    return null;
  }

  let body = text.replace(LEAD_IN_RE, '');
  body = collapseWhitespace(body);
  if (!body) return null;

  // One event sentence with a comma is not a list. "I have a meeting at 146b
  // sunset road, Unsworth heights" names one commitment, not two list items.
  const head = body.split(/,|\band\b/i)[0] ?? body;
  if (/\b(?:meeting|meet|appointment|booking|inspection|viewing|site\s+visit|catch\s+up|event|dentist|doctor)\b/i.test(head)) {
    return null;
  }

  // Optional trailing anchor. A bare clock or day ("at 11am") is timing, not
  // a place anchor, so it must never become the list title.
  let contextHint: string | null = null;
  const anchor = body.match(TRAILING_ANCHOR_RE);
  const anchorHint = anchor ? collapseWhitespace(anchor[1]) : '';
  const timeOnlyAnchor = /^(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|today|tomorrow|tonight|this\s+\w+|next\s+\w+|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)(?:\s+(?:today|tomorrow))?$/i.test(anchorHint);
  if (anchor && !timeOnlyAnchor) {
    contextHint = anchorHint;
    body = collapseWhitespace(body.slice(0, anchor.index));
  }

  // Optional leading action
  let action: string | null = null;
  const actionMatch = body.match(
    /^(order|buy|get|grab|fetch|collect|source|arrange|organise|organize|bring|take|find|pick\s*up)\b[\s:]*/i
  );
  if (actionMatch) {
    action = collapseWhitespace(actionMatch[1]);
    body = collapseWhitespace(body.slice(actionMatch[0].length));
  }

  if (!body) return null;

  // Any action verb left after the leading gather verb means a task dump, not
  // related nouns. A noun that is also a verb ("a check") then becomes a task,
  // which is the safe direction. Without this, "send the options on Thursday"
  // was read as a list item and the task was suppressed.
  if (ACTION_VERB_RE.test(body)) return null;

  // Need enumeration structure: commas and/or multiple "and" parts
  const hasEnumCue = /,/.test(body) || (body.match(/\band\b/gi) || []).length >= 1;
  if (!hasEnumCue) return null;

  const segments = splitItemEnumeration(body).map(stripItemDecorators).filter(Boolean);

  // A trailing duration clause is metadata for the primary task, not a list
  // item. More generally, any task-like segment means this is not a related
  // item enumeration.
  if (segments.some((segment) => DURATION_SEGMENT.test(segment))) return null;
  if (!isItemEnumeration(segments)) return null;

  // Require at least 2 items after cleaning
  if (segments.length < 2) return null;

  // Title: action if present; else first-item-class generic "List"
  // When we have an unresolved anchor and no action, prefer the anchor as title
  // so "milk, bread for Munstead" becomes titled toward the job/place.
  let title = 'List';
  const reasons: string[] = ['structural_enumeration'];
  if (action) {
    title = titleCaseAction(action);
    reasons.push('structural_action');
  } else if (contextHint) {
    title = contextHint
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    reasons.push('structural_anchor_title');
  }

  if (contextHint) reasons.push('structural_anchor');

  const items = segments.map((content) => ({
    content,
    source: 'speech',
    metadata: {} as Record<string, unknown>,
  }));

  return {
    title,
    items,
    contextHint,
    action,
    reasons,
  };
}

/** Convenience: map to CollectionItemInput[] already shaped. */
export function structuralItems(capture: StructuralCapture): CollectionItemInput[] {
  return capture.items.length ? capture.items : itemsFromText('');
}
