/**
 * Day-plan assembly.
 *
 * The semantic interpreter emits two parallel shapes for a spoken day dump:
 * action proposals that carry the work, and low-confidence `context_anchor`
 * proposals that carry a day, a clock or a deadline. Review shows both, so a
 * single appointment can appear twice and a clock can sit on a row that is not
 * the work it belongs to.
 *
 * This pass joins the two shapes. It also removes plan instructions that are
 * not work ("It should only take 15 minutes", "It is a fixed call") and folds
 * corrections into the row they correct instead of appending a second row.
 *
 * It only reshapes review proposals. It never authorises or persists a write.
 */
import { ACTION_VERB_RE, ACTION_VERBS } from '@/lib/speech/verbs';
import type { CaptureProposalItem } from './proposal';

const ACTION_VERB_SET = new Set<string>(ACTION_VERBS);

/** Words that carry no subject evidence when two spans are compared. */
const NOISE = new Set([
  'about', 'after', 'again', 'also', 'and', 'another', 'are', 'around',
  'because', 'been', 'before', 'being', 'between', 'both', 'but', 'call',
  'can', 'could', 'day', 'did', 'does', 'doing', 'done', 'for', 'from',
  'get', 'got', 'had', 'has', 'have', 'her', 'here', 'him', 'his', 'how',
  'into', 'its', 'just', 'like', 'make', 'may', 'might', 'more', 'most',
  'much', 'must', 'need', 'needs', 'not', 'now', 'off', 'once', 'one',
  'only', 'other', 'our', 'out', 'over', 'own', 'put', 'quite', 'rather',
  'really', 'said', 'same', 'she', 'should', 'since', 'some', 'still',
  'such', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these',
  'they', 'thing', 'things', 'this', 'those', 'through', 'too', 'under',
  'until', 'very', 'was', 'way', 'well', 'were', 'what', 'when', 'where',
  'which', 'while', 'who', 'why', 'will', 'with', 'would', 'you', 'your',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
  'sunday', 'today', 'tomorrow', 'tonight', 'morning', 'afternoon',
  'evening', 'week', 'weeks', 'next', 'last', 'time', 'minutes', 'minute',
  'mins', 'hour', 'hours', 'people', 'including', 'fixed', 'probably',
  'quick', 'small', 'personal', 'errand', 'job', 'okay', 'right',
  'actually', 'sorry', 'correction', 'move', 'preferably', 'lower',
  'priority', 'important', 'whole', 'lot', 'bunch', 'floating', 'properly',
]);

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLocaleLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 3 && !NOISE.has(word))
  );
}

function shared(left: Set<string>, right: Set<string>): number {
  let count = 0;
  left.forEach((word) => { if (right.has(word)) count += 1; });
  return count;
}

function spanIndex(rawText: string, source: string | undefined): number {
  if (!source) return -1;
  return rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
}

function normalize(text: string): string {
  return text.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isAnchor(proposal: CaptureProposalItem): boolean {
  return proposal.reason === 'context_anchor';
}

function isAppointment(proposal: CaptureProposalItem): boolean {
  return /\b(?:meeting|call|appointment|catch-?up)\b/i.test(proposal.sourceText ?? proposal.summary);
}

function hasClock(proposal: CaptureProposalItem): boolean {
  return !!proposal.intendedTime;
}

function hasDate(proposal: CaptureProposalItem): boolean {
  return !!(proposal.surfaceDate || proposal.dueDate);
}

/**
 * Non-action frames.
 *
 * A day dump contains three kinds of clause that look like work but are not:
 * instructions about the plan, commentary on the plan, and clauses that only
 * carry a duration. They are classified by grammatical shape, not by a list
 * of remembered sentences, so a new dump reaches the same verdict.
 */
const BARE_VERB_RE = /^(?:take|move|get|go|do|make|leave|send|check|find|bring|put|head|keep|hold|sort|fix|use|look|ring|call|email|book)$/i;
/** A verb plus a particle has no object: "Move to", "Take off". */
const BARE_VERB_PARTICLE_RE = /^(?:take|move|get|go|do|make|leave|send|check|find|bring|put|head|keep|hold|sort|fix|use|look|ring|call|email|book)\s+(?:to|at|for|from|with|into|on|in|over|by|up|off|down)$/i;

/** "Sorry, that's wrong", "Make that…", "move that to…". */
const CORRECTION_FRAME_RE = /^(?:(?:sorry|correction|no)\b|one\s+more\s+correction\b|make\s+that\b|move\s+that\s+to\b)|\b(?:actually,?\s+no|no,?\s+wait|scratch\s+that)\b/i;
/** The speaker's stance on the plan, with no act of its own. */
const STANCE_FRAME_RE = /^(?:i\s+(?:reckon|think|suppose|guess|imagine|feel)|ideally|honestly|to\s+be\s+honest|and\s+one\s+last\s+thing|one\s+last\s+thing)\b/i;
/**
 * A direction to the app, not work in the plan: a request to the speaker's
 * assistant, or a check that the plan itself holds together.
 */
const ASSISTANT_DIRECTIVE_RE = /^(?:(?:show|tell|give)\s+me\b|(?:make\s+sure|ensure)\b.*\b(?:accounted|covered|handled|included|fits?|flagged|noted|ready)\b|(?:flag|mark|note)\s+(?:it|this|that)\s+as\b)/i;
/** A pronoun subject with a copula, modal or naming verb describes the plan. */
const PLAN_COMMENTARY_RE = /^(?:it|that|this|these|those|there)(?:'s| is| are| was| were| should| will| would| can| does| depends| involves| takes?)\b/i;
/** A subordinate clause with a gerund and no subject: "before heading home". */
const GERUND_CLAUSE_RE = /^(?:before|after|when|once|while)\s+(?:[a-z]+\s+){0,2}(?:heading|going|leaving|arriving|getting|coming|driving|walking|travelling|traveling|starting|finishing)\b/i;
/** A passive requirement: "needs to be factored in", "needs sorting". */
const PASSIVE_STATE_RE = /\b(?:needs?|has|have)\s+to\s+be\s+\w+ed\b|\bneeds?\s+(?:factoring|sorting|checking|doing|going|fixing)\b/i;
/** A state, not an act: "I need to be up at 6:30". */
const STATE_BE_RE = /^(?:i|we)\s+(?:need|needs|have|want|'ll|will|should|must)?\s*(?:to\s+)?be\s+(?:up|in|there|ready|back|home|at|on|out)\b/i;
/** A summary that opens on a copula is a description. */
const COPULA_SUMMARY_RE = /^(?:it|that|this|these|those|there)(?:'s| is| are| was| were)\b/i;
/** A third-party subject describes a constraint, not work the speaker does. */
const DESCRIPTIVE_SUBJECT_RE = /^(?:the|their|his|her|its|my|our)\s+\w+(?:\s+\w+)?\s+(?:is|are|was|were|closes?|opens?|shuts?|starts?|ends?|wants?|needs?|stays?|remains?|depends?)\b/i;

/** Verbs that carry a duration rather than an object. */
const DURATION_VERBS = new Set([
  'take', 'takes', 'took', 'last', 'lasts', 'allow', 'allows', 'spend', 'spends',
  'be', 'is', 'are', 'was', 'were', 'get', 'gets', 'have', 'has', 'need', 'needs',
  'do', 'make', 'should', 'will', 'would', 'can', 'only', 'about', 'around',
]);
const DURATION_PHRASE_SOURCE = '(?:about|around|roughly|only)?\\s*\\d{1,3}\\s*[-\\s]\\s*(?:minutes?|mins?|hours?|hrs?)|(?:half\\s+an|quarter\\s+of\\s+an|an|one)\\s+hour';

function hasDuration(text: string): boolean {
  return new RegExp(DURATION_PHRASE_SOURCE, 'i').test(text);
}

/** True when the clause states only a length, with no object of its own. */
function durationOnly(text: string): boolean {
  if (!hasDuration(text)) return false;
  const rest = text
    .replace(new RegExp(DURATION_PHRASE_SOURCE, 'gi'), ' ')
    .toLocaleLowerCase();
  const words = rest.match(/[a-z]+/g) ?? [];
  return words.every((word) => !ACTION_VERB_SET.has(word) || DURATION_VERBS.has(word));
}

/** A named place turns a gerund fragment into a travel leg. */
function namesAPlace(text: string): boolean {
  const words = text.trim().split(/\s+/).slice(1);
  return words.some((word) => /^[A-Z][a-z]/.test(word));
}

/** A preference about the row just described, not a new act. */
const PREFERENCE_RES: RegExp[] = [
  /\bi\s+want\s+to\s+do\s+it\b/i,
  /\bi(?:'d| would)\s+(?:like|prefer|rather)\b/i,
  /\bget\s+it\s+done\s+by\b/i,
  /\bit\s+can\s+move\s+to\b/i,
];

/** A repetition of an appointment that must not become a second row. */
function restatesAppointment(proposal: CaptureProposalItem): boolean {
  return /\bstays?\s+(?:exactly\s+)?where\s+it\s+is\b/i.test(proposal.sourceText ?? '');
}

type FrameKind = 'none' | 'frame' | 'duration';

/** True when a prohibition is the whole clause, with no positive act after it. */
function isBareProhibition(source: string): boolean {
  const match = source.match(/^(?:don'?t|do\s+not)\b([^,;]*)(?:[,;]\s*(.*))?$/i);
  if (!match) return false;
  const tail = match[2] ?? '';
  if (!tail) return true;
  return !ACTION_VERB_RE.test(tail);
}

function classifyFrame(proposal: CaptureProposalItem): FrameKind {
  const source = (proposal.sourceText ?? '').trim();
  const summary = proposal.summary.trim().replace(/[.!?]+$/, '');
  if (BARE_VERB_RE.test(summary) || BARE_VERB_PARTICLE_RE.test(summary)) return 'frame';
  // A promoted appointment keeps its own correction wording.
  const appointment = isAppointment(proposal) && hasClock(proposal);
  if (!appointment && CORRECTION_FRAME_RE.test(source)) return 'frame';
  // A prohibition is a frame unless a second, positive act follows it in the
  // same span. Then that positive act still needs to reach review.
  if (isBareProhibition(source)) return 'frame';
  if (!appointment && durationOnly(source)) return 'duration';
  if (STANCE_FRAME_RE.test(source)) return 'frame';
  if (ASSISTANT_DIRECTIVE_RE.test(source) || ASSISTANT_DIRECTIVE_RE.test(summary)) return 'frame';
  if (PLAN_COMMENTARY_RE.test(source)) return 'frame';
  if (GERUND_CLAUSE_RE.test(source) && !namesAPlace(source)) return 'frame';
  if (PASSIVE_STATE_RE.test(summary)) return 'frame';
  if (STATE_BE_RE.test(source)) return 'frame';
  if (COPULA_SUMMARY_RE.test(summary)) return 'frame';
  if (DESCRIPTIVE_SUBJECT_RE.test(summary)) return 'frame';
  // An act whose only location is "there" annotates an existing row.
  if (/\bthere\b/i.test(summary) && !hasDate(proposal) && !hasClock(proposal)) return 'frame';
  return 'none';
}

function isInstruction(proposal: CaptureProposalItem): boolean {
  return classifyFrame(proposal) === 'frame';
}

function isPreference(proposal: CaptureProposalItem): boolean {
  const source = (proposal.sourceText ?? '').trim();
  return PREFERENCE_RES.some((pattern) => pattern.test(source));
}

/** Drop trailing commentary that is not part of the action title. */
function cleanSummary(summary: string): string {
  return summary
    .replace(/\s*,?\s*so\s+that(?:'s| is)\s+important\.?$/i, '')
    .replace(/\s*,?\s*so\s+that(?:'s| is)\s+that\.?$/i, '')
    .trim();
}

/**
 * A stated duration usually sits in the sentence that follows an appointment
 * ("Allow 30 minutes"). Read only that sentence, so a later task's duration
 * cannot attach to this one.
 */
function adjacentEstimate(rawText: string, source: string | undefined): number | null {
  if (!source) return null;
  const at = rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
  if (at < 0) return null;
  const rest = rawText.slice(at + source.length);
  const sourceEndsSentence = /[.!?…][)"']?\s*$/.test(source.trim());
  const sameSentenceTail = sourceEndsSentence ? '' : (rest.match(/^[^.!?]*/)?.[0] ?? '');
  const afterSame = sourceEndsSentence
    ? rest.replace(/^\s*[.!?…]+\s*/, '')
    : rest.slice(sameSentenceTail.length).replace(/^\s*[.!?…]+\s*/, '');
  const nextSentence = afterSame.match(/^[^.!?]*[.!?]?/)?.[0]?.trim() ?? '';
  // A following sentence only contributes when it is explicitly about the
  // duration just described ("Allow 45 minutes"), never a new action that owns
  // its own duration ("Also, I need to allow about 40 minutes ...").
  const durationOnlyNext = /^(?:allow|it\s+takes|that\s+takes|take|probably|roughly)\b/i.test(nextSentence)
    && !/\b(?:i|we)\s+(?:need|have|should|will|must)\b/i.test(nextSentence);
  const window = [sameSentenceTail, durationOnlyNext ? nextSentence : ''].join(' ').trim();
  if (!window) return null;
  const hourMatch = window.match(/\b(?:an?|one)\s+hour\b/i);
  const halfHour = window.match(/\bhalf\s+an\s+hour\b/i);
  const match = window.match(/\b(?:allow|takes?|about|for|roughly|probably)\s+(?:about\s+|around\s+)?(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i)
    ?? window.match(/\b(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i);
  if (match) {
    const amount = Number(match[1]);
    return /^(?:hours?|hrs?)$/i.test(match[2]) ? amount * 60 : amount;
  }
  if (halfHour) return 30;
  return hourMatch ? 60 : null;
}

/** "make that an hour" corrects the duration of the row just described. */
function correctedEstimate(text: string): number | null {
  const words: Record<string, number> = {
    'half an hour': 30, 'quarter of an hour': 15, 'an hour': 60, 'one hour': 60,
    'two hours': 120, 'three hours': 180, 'ninety minutes': 90,
  };
  const phrase = text.match(/\bmake\s+that\s+(half an hour|quarter of an hour|an hour|one hour|two hours|three hours|ninety minutes|\d{1,3}\s*(?:minutes?|mins?|hours?|hrs?))\b/i);
  if (!phrase) return null;
  const value = phrase[1].toLocaleLowerCase();
  if (words[value]) return words[value];
  const numeric = value.match(/(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)/);
  if (!numeric) return null;
  return /^(?:hours?|hrs?)$/.test(numeric[2]) ? Number(numeric[1]) * 60 : Number(numeric[1]);
}

/** "move that to 10:15" corrects the clock of the same appointment. */
function correctedClock(text: string): string | null {
  const match = text.match(/\bmove\s+that\s+to\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ?? '00';
  const meridiem = match[3]?.replace(/\./g, '').toLocaleLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (!meridiem && hour < 8) hour += 12;
  return `${String(hour).padStart(2, '0')}:${minute}`;
}

/** A stated day-of-month beats a bare weekday: "Friday the 18th" is the 18th. */
function explicitDayOfMonth(text: string, todayIso?: string): string | null {
  const match = text.match(/\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b/i);
  if (!match) return null;
  const day = Number(match[1]);
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const base = todayIso ? new Date(todayIso + 'T12:00:00') : new Date();
  const year = base.getFullYear();
  const month = base.getMonth();
  const candidate = new Date(year, month, day, 12);
  if (candidate.getDate() !== day) return null;
  if (candidate.getTime() < base.getTime() - 86400000) {
    const nextMonth = new Date(year, month + 1, day, 12);
    if (nextMonth.getDate() !== day) return null;
    return `${year}-${String(month + 2).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** True when the sentence before this span marks a correction. */
function correctionPrecedes(rawText: string, at: number): boolean {
  if (at < 0) return false;
  const before = rawText.slice(Math.max(0, at - 60), at);
  return /\b(?:sorry|actually|no,?\s+wait|that'?s\s+wrong|i\s+mean)\b/i.test(before);
}

function appointmentTitle(source: string): string {
  let body = source.trim();
  // Strip a leading clock before anything else: "At 8:30" is not a label.
  body = body.replace(/^(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\s*[,:—-]?\s*/i, '');
  // Correction cues can stack: "actually no, move that to 10:15, I have ...".
  for (let step = 0; step < 5; step += 1) {
    const before = body;
    body = body
      .replace(/^(?:actually|no|sorry|hmm|okay)\b[,\s—-]*/i, '')
      .replace(/^move\s+that\s+to\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\s*[,:—-]?\s*/i, '')
      .replace(/^(?:one\s+more\s+correction|correction|note|also|and)\s*[:,-]\s*/i, '');
    if (body === before) break;
  }
  body = body.replace(/^i\s+(?:have|'ve)\s+got\s+(?:a\s+)?/i, '');
  body = body.replace(/^i\s+(?:have|'ve)\s+(?:a\s+)?/i, '');
  body = body.replace(/^there(?:'s| is)\s+(?:a\s+)?/i, '');
  body = body.replace(/[.,;:!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!body) return source;
  return body.charAt(0).toLocaleUpperCase() + body.slice(1);
}

/** "I want to do it Monday" — resolve the preferred day named first. */
function firstWeekdayDate(text: string, todayIso?: string): string | null {
  const match = text.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i);
  if (!match || !todayIso) return null;
  const target = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    .indexOf(match[1].toLocaleLowerCase());
  const base = new Date(todayIso + 'T12:00:00');
  for (let offset = 0; offset < 14; offset += 1) {
    const candidate = new Date(base);
    candidate.setDate(base.getDate() + offset);
    if (candidate.getDay() === target) {
      return `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(candidate.getDate()).padStart(2, '0')}`;
    }
  }
  return null;
}

/** Every duration stated in a span, in minutes. */
function durationsIn(text: string): number[] {
  const found: number[] = [];
  let working = text;
  if (/\bhalf an hour\b/i.test(working)) {
    found.push(30);
    working = working.replace(/\bhalf an hour\b/gi, ' ');
  }
  if (/\bquarter of an hour\b/i.test(working)) {
    found.push(15);
    working = working.replace(/\bquarter of an hour\b/gi, ' ');
  }
  if (/\b(?:an?|one)\s+hour\b/i.test(working)) found.push(60);
  for (const match of working.matchAll(/(\d{1,3})\s*[-\s]\s*(minutes?|mins?|hours?|hrs?)\b/gi)) {
    found.push(/^h/i.test(match[2]) ? Number(match[1]) * 60 : Number(match[1]));
  }
  return found;
}

/**
 * An estimate must be stated for this row or in the sentences that follow it
 * ("Allow 30 minutes"). Otherwise it belongs to a neighbouring act, and review
 * would show the wrong duration on the card.
 */
/** Sentences that follow an act without starting a different act. */
function nearbyDurationContext(rawText: string, source: string): string {
  const at = rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
  if (at < 0) return '';
  const rest = rawText.slice(at + source.length);
  const sourceEndsSentence = /[.!?…][)"']?\s*$/.test(source.trim());
  const firstBreak = rest.search(/[.!?…](?:\s|$)/);
  const sameTail = sourceEndsSentence || firstBreak < 0 ? '' : rest.slice(0, firstBreak + 1);
  const remainder = sourceEndsSentence
    ? rest.replace(/^\s*[.!?…]+\s*/, '')
    : firstBreak < 0 ? '' : rest.slice(firstBreak + 1).replace(/^\s*/, '');
  const sentences = remainder.split(/(?<=[.!?…])\s+/).filter(Boolean);
  const parts: string[] = sameTail ? [sameTail] : [];
  for (const sentence of sentences) {
    // Stop before a sentence that introduces another act or a new fixed time.
    if (/^(?:also\b|then\b|after\s+that\b|next\b|finally\b|one\s+more\b|another\s+thing\b|there(?:'s|\s+is)\s+another\b|i\s+also\b|i\s+need\s+to\b|i(?:'ve|\s+have)\s+got\b|i\s+have\s+to\b|at\s+\d{1,2}(?::\d{2})?\b|on\s+(?:mon|tue|wed|thu|fri|sat|sun)\w*\b|tomorrow\b)/i.test(sentence)) {
      break;
    }
    parts.push(sentence);
  }
  return parts.join(' ');
}

function estimateSupported(rawText: string, source: string, estimate: number): boolean {
  if (durationsIn(source).includes(estimate)) return true;
  // A day-part work block carries its own length ("all morning" is 240).
  if (/\b(?:all[\s-]+day|whole\s+day|entire\s+day|all[\s-]+morning|whole\s+morning|all[\s-]+afternoon|whole\s+afternoon|all[\s-]+evening|most\s+of\s+the\s+(?:day|morning|afternoon))\b/i.test(source)) return true;
  const at = rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
  if (at < 0) return false;
  if (adjacentEstimate(rawText, source) === estimate) return true;
  // A following sentence that still talks about this act ("It should only
  // take 15 minutes", "That's a quick 10-minute job") supports it. The scan
  // stops at the next unrelated act, so a later drive length cannot leak back.
  return durationsIn(nearbyDurationContext(rawText, source)).includes(estimate);
}

function statedDuration(text: string): number | null {
  const match = text.match(/\b(?:a\s+)?(\d{1,3})[-\s]minutes?\b/i);
  return match ? Number(match[1]) : null;
}

/** Fill missing facets from an anchor without moving an existing value. */
function mergeFacets(
  action: CaptureProposalItem,
  anchor: CaptureProposalItem,
  rawText: string,
  todayIso?: string,
): CaptureProposalItem {
  const next: CaptureProposalItem = { ...action };
  const source = anchor.sourceText ?? '';
  const isDeadline = anchor.timeRole === 'deadline' || /\b(?:by|before|no\s+later\s+than)\b/i.test(source);

  if (anchor.surfaceDate && !isDeadline) next.surfaceDate = next.surfaceDate ?? anchor.surfaceDate;
  if (anchor.dueDate) next.dueDate = isDeadline ? anchor.dueDate : next.dueDate ?? anchor.dueDate;
  if (anchor.surfaceDate && isDeadline && !next.dueDate) next.dueDate = anchor.surfaceDate;
  // Never move a time that the action already owns. An anchor only fills a gap.
  if (anchor.intendedTime && !next.intendedTime) next.intendedTime = anchor.intendedTime;

  const dayOfMonth = explicitDayOfMonth(source, todayIso);
  if (dayOfMonth) {
    if (isDeadline) next.dueDate = dayOfMonth;
    else next.surfaceDate = dayOfMonth;
  }

  if (next.estimateMins == null) {
    next.estimateMins = statedDuration(source) ?? adjacentEstimate(rawText, source) ?? anchor.estimateMins ?? null;
  }
  return next;
}

/** Replace the superseded facets when the speaker corrects an earlier row. */
function replaceFacets(
  action: CaptureProposalItem,
  anchor: CaptureProposalItem,
  rawText: string,
  todayIso?: string,
): CaptureProposalItem {
  const next: CaptureProposalItem = { ...action };
  const source = anchor.sourceText ?? '';
  const dayOfMonth = explicitDayOfMonth(source, todayIso);
  const date = dayOfMonth ?? anchor.surfaceDate ?? anchor.dueDate ?? null;
  if (date) {
    next.surfaceDate = date;
    next.dueDate = null;
  }
  if (anchor.intendedTime) next.intendedTime = anchor.intendedTime;
  next.estimateMins = adjacentEstimate(rawText, source) ?? next.estimateMins ?? null;
  return next;
}

/**
 * Reshape proposals into one row per planned act.
 */
export function assembleDayPlanProposals(input: {
  proposals: CaptureProposalItem[];
  rawText: string;
  todayIso?: string;
}): CaptureProposalItem[] {
  const { rawText, todayIso } = input;
  const proposals = input.proposals.map((proposal) => ({
    ...proposal,
    summary: cleanSummary(proposal.summary),
  }));
  const dropped = new Set<number>();
  const replaced = new Map<number, CaptureProposalItem>();

  const rows = () => proposals
    .map((proposal, index) => ({ proposal, index }))
    .filter(({ index }) => !dropped.has(index) && !replaced.has(index));
  const actionIndexes = () => rows().filter(({ proposal }) => !isAnchor(proposal));

  const nearestBefore = (
    rawTextAt: number,
    predicate: (proposal: CaptureProposalItem) => boolean,
  ) => actionIndexes()
    .map(({ proposal, index }) => ({ proposal, index, at: spanIndex(rawText, proposal.sourceText) }))
    .filter(({ at, proposal }) => at >= 0 && at < rawTextAt && predicate(proposal))
    .sort((left, right) => right.at - left.at)[0];

  // 1. Corrections replace the row they correct. The corrected sentence owns
  //    the day, clock or duration; the original row keeps its identity.
  for (const { proposal: corrected, index } of rows()) {
    const source = corrected.sourceText ?? '';
    const at = spanIndex(rawText, source);

    // "Make that an hour" revises the length of the row just described and is
    // never work of its own, whatever else the same span mentions.
    const revised = correctedEstimate(source);
    if (revised != null) {
      const previous = rows()
        .filter(({ index: other }) => other !== index)
        .map(({ proposal, index: other }) => ({ proposal, index: other, at: spanIndex(rawText, proposal.sourceText) }))
        .filter(({ at: otherAt, proposal }) =>
          otherAt >= 0 && at >= 0 && otherAt < at &&
          (hasClock(proposal) || isAppointment(proposal)))
        .sort((left, right) => right.at - left.at)[0];
      if (previous) {
        replaced.set(previous.index, { ...previous.proposal, estimateMins: revised });
      }
      dropped.add(index);
      continue;
    }

    if (!hasClock(corrected) && !hasDate(corrected)) continue;
    const cue = /^(?:one\s+more\s+correction|sorry|correction)\b/i.test(source) ||
      correctionPrecedes(rawText, at);
    if (!cue) continue;
    if (/\bmake\s+that\b/i.test(source)) continue;

    const correctedTokens = tokens(source);
    const target = actionIndexes()
      .filter(({ index: actionIndex }) => actionIndex !== index)
      .map(({ proposal: action, index: actionIndex }) => ({
        action, actionIndex,
        at: spanIndex(rawText, action.sourceText),
        score: shared(correctedTokens, tokens((action.sourceText ?? '') + ' ' + action.summary)),
      }))
      .filter(({ at: actionAt }) => actionAt >= 0 && at >= 0 && actionAt < at)
      .sort((left, right) => right.score - left.score)[0];
    if (target && target.score >= 1) {
      replaced.set(target.actionIndex, replaceFacets(target.action, corrected, rawText, todayIso));
      dropped.add(index);
    }
  }

  // 2. Join an anchor to the action it describes. Shared subject evidence is
  //    required, except for a pronoun reference ("that's ...", "it's ...")
  //    that points back at the nearest earlier action.
  for (const { proposal: anchor, index } of rows().filter(({ proposal }) => isAnchor(proposal))) {
    if (dropped.has(index)) continue;
    const source = anchor.sourceText ?? '';
    const anchorTokens = tokens(source);
    const anchorAt = spanIndex(rawText, source);
    const candidates = actionIndexes()
      .map(({ proposal: action, index: actionIndex }) => {
        const actionAt = spanIndex(rawText, action.sourceText);
        const before = anchorAt >= 0 && actionAt >= 0 && actionAt < anchorAt;
        const distance = before ? anchorAt - actionAt : Number.MAX_SAFE_INTEGER;
        return {
          action, actionIndex,
          score: shared(anchorTokens, tokens((action.sourceText ?? '') + ' ' + action.summary)),
          before, distance,
        };
      });

    const strong = candidates
      .filter(({ score }) => score >= 2)
      .sort((left, right) => right.score - left.score || left.distance - right.distance)[0];
    const pronoun = /^(?:that|this|it)(?:'s| is|'ll| will|\s+is)?\b/i.test(source);
    const referenced = pronoun
      ? candidates
        .filter(({ before, distance }) => before && distance < 400)
        .sort((left, right) => left.distance - right.distance)[0]
      : undefined;
    const match = strong ?? referenced;

    if (match) {
      replaced.set(match.actionIndex, mergeFacets(match.action, anchor, rawText, todayIso));
      dropped.add(index);
      continue;
    }

    if (restatesAppointment(anchor)) {
      dropped.add(index);
      continue;
    }

    // 3. An appointment-shaped anchor ("At 8:30 I have a meeting with James")
    //    is the appointment itself. Promote it, with the corrected clock when
    //    the same sentence revises an earlier time.
    if (isAppointment(anchor) && hasClock(anchor)) {
      const corrected = correctedClock(source) ?? anchor.intendedTime ?? null;
      const following = rawText.slice(anchorAt + source.length, anchorAt + source.length + 120);
      const promoted: CaptureProposalItem = {
        ...anchor,
        summary: appointmentTitle(source),
        intendedTime: corrected,
        timeRole: 'event',
        reason: 'positive_action',
        confidence: Math.max(anchor.confidence ?? 0, 0.68),
        estimateMins: correctedEstimate(following) ?? adjacentEstimate(rawText, source) ?? anchor.estimateMins ?? null,
      };
      replaced.set(index, promoted);
      continue;
    }

    if (isInstruction(anchor)) dropped.add(index);
  }

  // 3b. A clause that states only a duration is a length for the act before
  //     it, not work of its own. Keep the length on that act, then remove the
  //     clause. An act that already has a length keeps its own value.
  proposals.forEach((proposal, index) => {
    if (dropped.has(index) || replaced.has(index)) return;
    if (classifyFrame(proposal) !== 'duration') return;
    const duration = proposal.estimateMins
      ?? durationsIn(proposal.sourceText ?? '')[0]
      ?? durationsIn(proposal.summary)[0]
      ?? null;
    const at = spanIndex(rawText, proposal.sourceText);
    const target = at >= 0 ? nearestBefore(at, () => true) : undefined;
    if (duration != null && target && target.proposal.estimateMins == null) {
      replaced.set(target.index, { ...target.proposal, estimateMins: duration });
    }
    dropped.add(index);
  });

  // 3c. Preferences set the day or fallback for the row just described. They
  //     are not work in their own right.
  for (const { proposal, index } of rows()) {
    if (dropped.has(index) || replaced.has(index)) continue;
    if (!isPreference(proposal)) continue;
    const at = spanIndex(rawText, proposal.sourceText);
    const previous = nearestBefore(at, (action) =>
      !isInstruction(action) && (!hasDate(action) || !hasClock(action)));
    if (previous) {
      const merged = mergeFacets(previous.proposal, proposal, rawText, todayIso);
      // The preferred day comes first: "do it Monday ... it can move to Tuesday".
      const preferred = firstWeekdayDate(proposal.sourceText ?? '', todayIso);
      replaced.set(previous.index, {
        ...merged,
        ...(preferred ? { surfaceDate: preferred } : {}),
        estimateMins: merged.estimateMins ?? proposal.estimateMins ?? null,
      });
    }
    dropped.add(index);
  }

  // 3d. A later "not Thursday morning" beats the deadline it names.
  const keptAnchors = rows().filter(({ proposal }) => isAnchor(proposal));
  for (const { proposal: later, index: laterIndex } of keptAnchors) {
    const negative = (later.sourceText ?? '').match(/\bnot\s+(?:the\s+)?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|today|tomorrow)\b/i);
    if (!negative) continue;
    for (const { proposal: earlier, index: earlierIndex } of keptAnchors) {
      if (earlierIndex === laterIndex || dropped.has(earlierIndex)) continue;
      if (!new RegExp(negative[1], 'i').test(earlier.sourceText ?? '')) continue;
      const sharedSubject = shared(tokens(earlier.sourceText ?? ''), tokens(later.sourceText ?? ''));
      if (sharedSubject >= 1) dropped.add(earlierIndex);
    }
  }

  // 3e. Drop the non-action frames that remain: commentary about the plan,
  //     directions to the app, and clauses that only restate an appointment.
  proposals.forEach((proposal, index) => {
    if (dropped.has(index)) return;
    if (isInstruction(replaced.get(index) ?? proposal)) dropped.add(index);
  });

  // 4. Clean the rows that remain: read a lunch window from its start, and
  //    keep a "next week" item undated until the day is confirmed.
  proposals.forEach((original, index) => {
    if (dropped.has(index)) return;
    let next = replaced.get(index) ?? original;
    const source = next.sourceText ?? '';
    const window = source.match(/\bbetween\s+(\d{1,2})(?::(\d{2}))?\s*(?:am|pm)?\s+and\b/i);
    if (window && next.estimateMins == null) {
      let hour = Number(window[1]);
      if (hour < 8) hour += 12;
      next = {
        ...next,
        intendedTime: `${String(hour).padStart(2, '0')}:${window[2] ?? '00'}`,
        estimateMins: adjacentEstimate(rawText, source) ?? next.estimateMins ?? null,
      };
    }
    if (/\bnext\s+week\b/i.test(source) && next.dueDate === todayIso) {
      next = { ...next, dueDate: null };
    }
    // A due date that repeats the plan day is noise in review.
    if (next.dueDate && next.surfaceDate && next.dueDate === next.surfaceDate) {
      next = { ...next, dueDate: null };
    }
    // A revision can sit inside the same span: "... allow 45 minutes. Make
    // that an hour ...". The revised length wins.
    const revised = correctedEstimate(source);
    if (revised != null) next = { ...next, estimateMins: revised };
    // "ready Wednesday afternoon" is an afternoon slot, not the morning.
    const dayPart = source.match(/\bready\s+(?:\w+\s+)?(morning|afternoon|evening)\b/i);
    if (dayPart) {
      const clock = dayPart[1].toLocaleLowerCase() === 'afternoon' ? '15:00'
        : dayPart[1].toLocaleLowerCase() === 'evening' ? '18:00' : '09:00';
      next = { ...next, intendedTime: clock };
    }
    if (isAnchor(next) && /^lunch\b/i.test(source)) {
      next = { ...next, summary: 'Lunch' };
    }
    // A length stated in the sentence after the act ("Allow 60 minutes")
    // belongs to that act when nothing else has claimed it.
    if (next.estimateMins == null && source) {
      const adjacent = adjacentEstimate(rawText, source);
      if (adjacent != null) next = { ...next, estimateMins: adjacent };
    }
    if (next.estimateMins != null && source && !estimateSupported(rawText, source, next.estimateMins)) {
      next = { ...next, estimateMins: null };
    }
    if (next !== original) replaced.set(index, next);
  });

  const promotedSources = [...replaced.values()]
    .map((proposal) => normalize(proposal.sourceText ?? ''))
    .filter(Boolean);
  proposals.forEach((proposal, index) => {
    if (dropped.has(index) || replaced.has(index)) return;
    if (proposal.blocked !== true) return;
    const source = normalize(proposal.sourceText ?? '');
    if (!source) return;
    if (promotedSources.some((promoted) => promoted.includes(source) || source.includes(promoted))) {
      dropped.add(index);
    }
  });

  return proposals.flatMap((proposal, index) =>
    dropped.has(index) ? [] : [replaced.get(index) ?? proposal]
  );
}
