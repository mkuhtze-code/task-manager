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
import type { CaptureProposalItem } from './proposal';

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
 * Plan instructions describe the plan, not work in it. They must never become
 * review rows. The list is deliberately narrow: only frames that cannot carry
 * an object of their own.
 */
const INSTRUCTION_SOURCE_RES: RegExp[] = [
  /^it\s+(?:should|will|'ll|would|does)\s+(?:only\s+)?(?:take|be)\b/i,
  /^it\s+(?:is|'s)\s+(?:a\s+)?(?:fixed|separate)\b/i,
  /^it\s+involves\b/i,
  /^i\s+reckon\s+it\b/i,
  /^allow\s+(?:about\s+|around\s+)?\d/i,
  /^that(?:'s| is)\s+(?:a\s+)?(?:quick|small|separate|personal)\b/i,
  /^these\s+are\b/i,
  /^make\s+sure\b/i,
  /^flag\s+it\b/i,
  /^it\s+depends\s+on\b/i,
  /^before\s+heading\s+home\b/i,
  /^travel\s+from\b.*\bfactored\s+in\b/i,
  /^i\s+need\s+to\s+leave\s+the\s+car\s+there\b/i,
  /^ideally\s+/i,
  /^sorry\b/i,
  /^one\s+more\s+correction\b/i,
  /^actually\s*,?\s*make\s+that\b/i,
  /^at\s+\d{1,2}(?::\d{2})?\s*,?\s*actually\s+no\b/i,
  /^the\s+\d{1,2}(?::\d{2})?\s+\w+\s+meeting\s+stays\b/i,
  /^and\s+one\s+last\s+thing\b/i,
  /\bis\s+more\s+important\s+than\b/i,
  /^i\s+(?:want|need)\s+to\s+be\s+up\b/i,
  /^the\s+visit\s+itself\s+should\s+take\b/i,
  /^their\s+office\s+closes\b/i,
];

const BARE_VERB_RE = /^(?:take|move|get|go|do|make|leave|send|check|find|bring|put|head|keep|hold|sort|fix|use|look|ring|call|email|book)$/i;

/** A preference about the row just described, not a new act. */
const PREFERENCE_RES: RegExp[] = [
  /\bi\s+want\s+to\s+do\s+it\b/i,
  /\bi(?:'d| would)\s+like\s+to\s+do\s+it\b/i,
  /\bi(?:'d| would)\s+like\s+to\s+get\s+it\s+done\b/i,
  /\bget\s+it\s+done\s+by\b/i,
  /\bit\s+can\s+move\s+to\b/i,
];

/** A repetition of an appointment that must not become a second row. */
function restatesAppointment(proposal: CaptureProposalItem): boolean {
  return /\bstays?\s+(?:exactly\s+)?where\s+it\s+is\b/i.test(proposal.sourceText ?? '');
}

function isInstruction(proposal: CaptureProposalItem): boolean {
  const source = (proposal.sourceText ?? '').trim();
  const summary = proposal.summary.trim();
  if (BARE_VERB_RE.test(summary.replace(/[.!?]+$/, ''))) return true;
  return INSTRUCTION_SOURCE_RES.some((pattern) => pattern.test(source));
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
  const boundary = rest.match(/^[^.!?]*[.!?]?\s*/);
  const first = boundary?.[0] ?? '';
  const after = rest.slice(first.length);
  const nextSentence = after.match(/^[^.!?]*[.!?]?/)?.[0] ?? '';
  const window = /^\s*(?:allow|it\s+takes|that\s+takes|take|probably|roughly)\b/i.test(nextSentence)
    ? first + nextSentence
    : first;
  const match = window.match(/\b(?:allow|takes?|about|for|roughly|probably)\s+(?:about\s+|around\s+)?(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i)
    ?? window.match(/\b(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i);
  if (!match) return null;
  const amount = Number(match[1]);
  return /^(?:hours?|hrs?)$/i.test(match[2]) ? amount * 60 : amount;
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
function estimateSupported(rawText: string, source: string, estimate: number): boolean {
  if (durationsIn(source).includes(estimate)) return true;
  // A day-part work block carries its own length ("all morning" is 240).
  if (/\b(?:all[\s-]+day|whole\s+day|entire\s+day|all[\s-]+morning|whole\s+morning|all[\s-]+afternoon|whole\s+afternoon|all[\s-]+evening|most\s+of\s+the\s+(?:day|morning|afternoon))\b/i.test(source)) return true;
  const at = rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
  if (at < 0) return false;
  const rest = rawText.slice(at + source.length);
  const window = rest.split(/(?<=[.!?])\s+|\n+/).slice(0, 3).join(' ');
  return durationsIn(window).includes(estimate);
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
  if (anchor.surfaceDate && isDeadline) next.dueDate = anchor.surfaceDate;
  if (anchor.intendedTime) next.intendedTime = anchor.intendedTime;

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
    if (!hasClock(corrected) && !hasDate(corrected)) continue;
    const source = corrected.sourceText ?? '';
    const at = spanIndex(rawText, source);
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

  // 3b. Drop plan instructions before preferences look for the row that a
  //     preference is about ("I want to do it Monday ...").
  proposals.forEach((proposal, index) => {
    if (dropped.has(index) || replaced.has(index)) return;
    if (isInstruction(proposal)) dropped.add(index);
  });

  // 3c. Preferences set the day or fallback for the row just described. They
  //     are not work in their own right.
  for (const { proposal, index } of rows()) {
    if (dropped.has(index) || replaced.has(index)) continue;
    if (!isPreference(proposal)) continue;
    const at = spanIndex(rawText, proposal.sourceText);
    const previous = nearestBefore(at, (action) => !hasDate(action) || !hasClock(action));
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
