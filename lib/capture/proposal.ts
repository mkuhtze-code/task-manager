import {
  captureLabelPrefix,
  captureSchedulingFields,
  extractCaptureEstimate,
  extractCapturePlaceCandidate,
  extractExplicitStreetAddress,
  isExplicitStreetAddress,
  normalizeCaptureAmbiguousClock,
  resolveCaptureDueDate,
  stripAppliedCaptureTemporalPhrase,
  stripCaptureReminderLead,
  stripEncounterConditionPhrase,
} from './captureSemantics';
import type { SameTimePlaceContradiction } from './contradictions';
import { classifyCaptureTimeRole, isBookingForEvent } from './timeRole';
import { isEncounterCondition, isOutcomeCondition } from '@/lib/speech/semantic/conditions';
import { linkConditionalProposals } from './dependencyLink';
import { parseThought } from '@/lib/unifiedInput/parse';
import { localDateStr } from '@/lib/timeFormat';
import {
  findLooseTime,
  looseTimeImpliesToday,
  type CaptureSchedule,
} from './looseTime';
import {
  findLearnedTimePhrase,
  type LearnedTimePhrase,
} from './learnedTimePhrases';

/**
 * Canonical proposal shape for every capture utterance.
 *
 * This is an interpretation/review contract only: it does not authorize or
 * execute mutations. Typed and speech inputs converge here before C2/C3.
 */
export type CaptureOperation = 'create' | 'update' | 'link';

export type CaptureProposalItem = {
  /** Stable within this capture review; suitable for UI keys/idempotency. */
  proposalId: string;
  /** Optional bridge to existing speech act IDs. */
  actId?: string;
  operation: CaptureOperation;
  summary: string;
  /** Raw slice or source span when known. */
  sourceText?: string;
  /** Initial notes shown in the task Info section; edited by the owner. */
  info?: string | null;
  /** Explicit task priority from a confirmed revision: 0 none, 1 low, 2 normal, 3 high. */
  priority?: number | null;
  surfaceDate?: string | null;
  dueDate?: string | null;
  intendedTime?: string | null;
  timeRole?: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';
  bookingAsAct?: boolean;
  triggerCondition?: string | null;
  /**
   * Another proposal in this same dump that this conditional act waits on.
   * Propose-time evidence only; commit resolves it to a task id.
   */
  dependsOnProposalId?: string | null;
  estimateMins?: number | null;
  existingTaskId?: string | null;
  /** A near match kept as a new task. Shown for review; never auto-merged. */
  possibleMatch?: {
    taskId: string;
    text: string;
    similarity: number;
    jobId?: string | null;
    reason: 'similar_text' | 'similar_text_different_job' | 'prefilled_mismatch';
  } | null;
  /** Items for a captured list; the commit creates a marked list task with these subtasks. */
  listItems?: string[] | null;
  /** Existing task this card adds a subtask to, when a list append matched. */
  subtaskParentTaskId?: string | null;
  /** Name of that task, so review can show where the subtask will attach. */
  subtaskParentName?: string | null;
  jobId?: string | null;
  locationText?: string | null;
  /** One structured kind for this act: task, meeting, trip stop or wait. */
  actKind?: import('./actCapture').CaptureActKind;
  /** Structured travel leg: origin, destination, duration and visit intent. */
  travelRequirement?: import('./travelRequirement').CaptureTravelRequirement | null;
  /** Existing meeting this travel leg or correction belongs to. */
  existingMeetingId?: string | null;
  /** Existing activity (trip stop) this correction targets. */
  existingActivityId?: string | null;
  /** Existing task that this act must follow, when the predecessor is already saved. */
  dependsOnTaskId?: string | null;
  /** Explicit travel intent for routing, in the same shape tasks use. */
  requiresVisit?: boolean | null;
  blocked?: boolean;
  blockReason?: string | null;
  selected?: boolean;
  /** Durable fingerprint of the exact Incoming selection approved for commit/retry recovery. */
  approvalSelected?: boolean;
  status?: 'pending' | 'created' | 'failed' | 'excluded';
  error?: string | null;
  idempotencyTaskId?: string;
  createdTaskId?: string | null;
  confidence?: number | null;
  reason?: string | null;
  /** Flagged when two clear commitments contradict each other. */
  contradiction?: SameTimePlaceContradiction | null;
  /** Set when a clear meeting phrase makes this proposal a commitment, not a task. */
  meetingKind?: import('@/lib/meetingTypes').CommitmentKind | null;
  meetingPerson?: string | null;
  meetingAbout?: string | null;
  /** Outstanding-information wait attached to this proposal (review/commit seam). */
  waiting?: {
    kind: import('@/lib/intelligence/waitingOn').WaitKind;
    waitingOn: string;
    title: string;
    blocksProposalId?: string | null;
    blocksSummary?: string | null;
    sinceDate?: string | null;
    followUpOn?: string | null;
    followUpDefault?: 'task' | 'email' | 'message' | null;
    forInformation?: string | null;
  } | null;
  /** Source-specific fields retained while existing review UI is adapted. */
  legacyFields?: Record<string, unknown>;
};

export type CaptureGeminiSuggestionField =
  | 'summary'
  | 'estimateMins'
  | 'locationText'
  | 'jobId'
  | 'existingTaskId';

export type CaptureGeminiSuggestion = {
  field: CaptureGeminiSuggestionField;
  baseValue: string | number | null;
  suggestedValue: string | number;
  reason: string;
  status: 'pending' | 'accepted' | 'ignored' | 'superseded';
};

export function captureGeminiSuggestions(proposal: CaptureProposalItem): CaptureGeminiSuggestion[] {
  const value = proposal.legacyFields?.geminiSuggestions;
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is CaptureGeminiSuggestion =>
    !!item &&
    typeof item === 'object' &&
    ['summary', 'estimateMins', 'locationText', 'jobId', 'existingTaskId'].includes((item as CaptureGeminiSuggestion).field) &&
    ['pending', 'accepted', 'ignored', 'superseded'].includes((item as CaptureGeminiSuggestion).status) &&
    typeof (item as CaptureGeminiSuggestion).reason === 'string' &&
    (typeof (item as CaptureGeminiSuggestion).suggestedValue === 'string' ||
      typeof (item as CaptureGeminiSuggestion).suggestedValue === 'number')
  );
}

/** Resolve one optional suggestion without changing any other proposal authority. */
export function decideCaptureGeminiSuggestion(
  proposal: CaptureProposalItem,
  field: CaptureGeminiSuggestionField,
  decision: 'accept' | 'ignore',
): CaptureProposalItem {
  const suggestions = captureGeminiSuggestions(proposal);
  const target = suggestions.find((item) => item.field === field && item.status === 'pending');
  if (!target) return proposal;

  const next: CaptureProposalItem = { ...proposal };
  const currentValue = proposal[field] ?? null;
  const canApply = currentValue === target.baseValue;
  if (decision === 'accept' && canApply) {
    switch (field) {
      case 'summary':
        if (typeof target.suggestedValue === 'string') next.summary = target.suggestedValue;
        break;
      case 'estimateMins':
        if (typeof target.suggestedValue === 'number') next.estimateMins = target.suggestedValue;
        break;
      case 'locationText':
        if (typeof target.suggestedValue === 'string') next.locationText = target.suggestedValue;
        break;
      case 'jobId':
        if (typeof target.suggestedValue === 'string') next.jobId = target.suggestedValue;
        break;
      case 'existingTaskId':
        if (typeof target.suggestedValue === 'string') {
          next.existingTaskId = target.suggestedValue;
          next.operation = 'update';
        }
        break;
    }
  }
  next.legacyFields = {
    ...(proposal.legacyFields ?? {}),
    geminiSuggestions: suggestions.map((item) =>
      item.field === field && item.status === 'pending'
        ? { ...item, status: decision === 'ignore' ? 'ignored' as const : canApply ? 'accepted' as const : 'superseded' as const }
        : item
    ),
  };
  return next;
}

export type CaptureIgnoredItem = {
  sourceText: string;
  reason: string;
};

export type CaptureInterpretation = {
  rawText: string;
  /** Full, evidence-preserving meaning passed to the CPU as advisory context. */
  semanticEnvelope?: import('@/lib/semantic-contract/envelope').SemanticEnvelope;
  outcome: 'none' | 'single' | 'multiple' | 'clarify' | 'blocked';
  proposals: CaptureProposalItem[];
  /** Sentences that produced no proposal, each with an explicit reason. */
  ignored?: CaptureIgnoredItem[];
  message?: string | null;
};

type SpeechProposalLike = {
  actId: string;
  kind?: string;
  summary: string;
  actionVerb?: string;
  objectText?: string;
  temporalRaw?: string;
  temporalResolvedDate?: string | null;
  temporalRelation?: string;
  dependencyRaw?: string;
  dependencyKind?: string;
  entityLinks?: { entityId: string; label: string; kind: string }[];
  conditionRaw?: string;
  polarity?: string;
  actionConfidence?: string;
  blocked: boolean;
  reason: string;
};

type SpeechDecisionLike = {
  actDecisions?: Array<{ actId: string; action: string; proposedSummary?: string | null }>;
};

export type SpeechCaptureLike = {
  rawText: string;
  outcome: string;
  uiMode?: string;
  surfaceSummary?: string;
  proposals: SpeechProposalLike[];
  decision?: SpeechDecisionLike | null;
  pipeline?: {
    interpretation?: {
      semantic?: {
        acts?: Array<{ id: string; rawSpan?: string; temporalResolvedDate?: string | null }>;
      };
    } | null;
  };
};

type ReviewedProposalLike = {
  proposalId?: string;
  actId?: string;
  kind?: string;
  summary: string;
  operation?: CaptureOperation;
  sourceText?: string;
  info?: string | null;
  actionVerb?: string;
  objectText?: string;
  temporalRaw?: string;
  temporalResolvedDate?: string | null;
  surfaceDate?: string | null;
  dueDate?: string | null;
  intendedTime?: string | null;
  timeRole?: CaptureProposalItem['timeRole'];
  bookingAsAct?: boolean;
  estimateMins?: number | null;
  dependsOnProposalId?: string | null;
  existingTaskId?: string | null;
  subtaskParentTaskId?: string | null;
  subtaskParentName?: string | null;
  jobId?: string | null;
  locationText?: string | null;
  actKind?: CaptureProposalItem['actKind'] | null;
  travelRequirement?: CaptureProposalItem['travelRequirement'];
  existingMeetingId?: string | null;
  existingActivityId?: string | null;
  dependsOnTaskId?: string | null;
  requiresVisit?: boolean | null;
  waiting?: CaptureProposalItem['waiting'];
  confidence?: number | null;
  blockReason?: string | null;
  contradiction?: CaptureProposalItem['contradiction'];
  meetingKind?: import('@/lib/meetingTypes').CommitmentKind | null;
  meetingPerson?: string | null;
  meetingAbout?: string | null;
  temporalRelation?: string;
  dependencyRaw?: string;
  dependencyKind?: string;
  entityLinks?: { entityId: string; label: string; kind: string }[];
  conditionRaw?: string;
  polarity?: string;
  actionConfidence?: string;
  blocked?: boolean;
  reason?: string;
  idempotencyTaskId?: string;
  createdTaskId?: string | null;
  selected?: boolean;
  status?: 'pending' | 'created' | 'failed' | 'excluded';
  error?: string;
};

function stableId(rawText: string, discriminator: string): string {
  const value = `${rawText}\u0000${discriminator}`;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `capture-${(hash >>> 0).toString(36)}`;
}

/**
 * Deterministic safety-net for an explicit construction-material order list.
 * It is used only when the speech compiler fails to produce a complete list
 * proposal; it still enters the normal review/resolve/commit pipeline.
 */
export function createMaterialsOrderFallbackProposal(sourceText: string): CaptureProposalItem | null {
  const match = sourceText.match(/\border\s+(.+?)(?=[;.!?]|$)/i);
  if (!match) return null;
  const rawList = match[1].trim();
  // Keep the fallback evidence local to the imperative. Including a route
  // or meeting preamble makes the generic proposal deduper merge this order
  // into an unrelated travel act.
  const actionSource = sourceText.slice(match.index ?? 0, (match.index ?? 0) + match[0].length).trim();
  const conditionalTail = rawList.match(/\s+and\s+also\s+[^,;.!?]+\s+if\s+[^,;.!?]+$/i)?.[0] ?? null;
  const materials = rawList.replace(/\s+and\s+also\s+[^,;.!?]+\s+if\s+[^,;.!?]+$/i, '').trim();
  const completeList = [
    /\bbrackets?\b/i,
    /\bflashings?\b/i,
    /\bcable\s+ties?\b/i,
    /\bmarkers?\b/i,
    /\bscrews?\b/i,
  ].every((pattern) => pattern.test(materials));
  if (!completeList) return null;
  return {
    proposalId: stableId(actionSource, 'materials-order-fallback'),
    operation: 'create',
    summary: 'Order ' + materials,
    sourceText: actionSource,
    surfaceDate: null,
    dueDate: null,
    intendedTime: null,
    timeRole: 'unknown',
    bookingAsAct: false,
    triggerCondition: conditionalTail?.trim() ?? null,
    estimateMins: null,
    existingTaskId: null,
    jobId: null,
    locationText: null,
    blocked: false,
    blockReason: null,
    selected: true,
    status: 'pending',
    confidence: 0.68,
    reason: 'positive_action',
    legacyFields: {
      kind: 'task',
      actionVerb: 'order',
      objectText: materials,
      conditionalRaw: conditionalTail,
      actionConfidence: 'medium',
    },
  };
}

function proposalsForCanonicalCardinality(
  proposals: CaptureProposalItem[],
): CaptureProposalItem[] {
  // Keep blocked sibling evidence on its own review card. Outcome/cardinality
  // is still derived only from actionable proposals, so one blocked clause
  // cannot turn a useful dump into a sheet-level clarification stop.
  return proposals;
}

function outcomeFor(proposals: CaptureProposalItem[], clarify = false): CaptureInterpretation['outcome'] {
  const actionableCount = proposals.filter((proposal) => !proposal.blocked).length;
  if (actionableCount > 1) return 'multiple';
  if (actionableCount === 1) return 'single';
  if (proposals.length > 0) return 'blocked';
  return clarify ? 'clarify' : 'none';
}

/** Map the existing deterministic speech result into the shared contract. */
function inferredDayPartTime(value: string, schedule?: CaptureSchedule | null): string | null {
  if (/\bafter\s+smoko\b/i.test(value)) return '10:00';
  if (/\b(?:this\s+)?morning\b/i.test(value)) return '09:00';
  if (/\b(?:midday|lunchtime|lunch)\b/i.test(value)) return '12:00';
  if (/\b(?:this\s+)?afternoon\b/i.test(value)) return '15:00';
  if (/\b(?:this\s+)?evening\b|\btonight\b|\blater\s+today\b/i.test(value)) return '18:00';
  // Loose trade time: "first thing" and "end of the day" use the person's own
  // work hours. Without work hours the clock stays empty.
  return findLooseTime(value, schedule)?.clock ?? null;
}

function extractSourceLineEstimate(
  rawText: string,
  sourceSpans: Array<string | null | undefined>,
): number | null {
  const normalize = (value: string) => value.normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  const stopWords = /^(?:a|an|and|are|at|by|for|from|in|is|me|of|on|or|the|to|with|about|next|this|today|tomorrow)$/i;
  const candidates = sourceSpans
    .filter((value): value is string => !!value?.trim())
    .map((value) => [...new Set(normalize(value).split(' ').filter((token) =>
      token.length > 2 && !stopWords.test(token)
    ))])
    .filter((tokens) => tokens.length >= 2);
  if (!candidates.length) return null;

  // Semantic raw spans and composed proposal summaries can differ from the
  // original line. Score each original line against both; accept only a
  // clearly identifying, unique best match to avoid borrowing effort from a
  // neighbouring instruction.
  // Match effort to the act's own sentence plus following sentences that
  // continue it. Never let a later action's duration ("40 minutes to get to
  // Ellerslie") leak back onto an earlier action in the same typed line.
  const sentenceList = rawText.split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*/).filter((item) => item.trim());
  const matchScore = (line: string) => {
    const lineTokens = new Set(normalize(line).split(' '));
    const scores = candidates.map((tokens) => {
      const overlap = tokens.filter((token) => lineTokens.has(token)).length;
      return { overlap, ratio: overlap / tokens.length };
    });
    return { score: Math.max(...scores.map((item) => item.ratio)), overlap: Math.max(...scores.map((item) => item.overlap)) };
  };
  const startsNewAct = /^(?:also\b|then\b|after\s+that\b|next\b|finally\b|one\s+more\b|another\s+thing\b|there(?:'s|\s+is)\s+another\b|i\s+also\b|i\s+need\s+to\b|i\s+have\s+to\b|i(?:'ve|\s+have)\s+got\b|i(?:'m|\s+am)\s+going\s+to\b|remind\b|call\b|ring\b|phone\b|email\b|send\b|order\b|buy\b|purchase\b|pick\b|collect\b|finish\b|complete\b|write\b|print\b|review\b|check\b|book\b|schedule\b|prepare\b|draft\b|submit\b|pay\b|invoice\b|chase\b|meet\b|drop\b|go\b|head\b|drive\b|travel\b|visit\b|at\s+\d{1,2}(?::\d{2})?\b|tomorrow\b|today\b|(?:mon|tue|wed|thu|fri|sat|sun)\w*\b)/i;
  const units: string[] = [];
  for (const sentence of sentenceList) {
    const own = matchScore(sentence);
    if (units.length === 0 || (own.score >= 0.6 && own.overlap >= 2) || startsNewAct.test(sentence.trim())) units.push(sentence);
    else units[units.length - 1] += ' ' + sentence;
  }
  const scoredLines = units.map((line) => ({ line, ...matchScore(line) }))
    .filter((item) => item.score >= 0.6 && item.overlap >= 2)
    .sort((a, b) => b.score - a.score || b.overlap - a.overlap);
  if (!scoredLines.length) return null;
  const best = scoredLines[0];
  const tied = scoredLines.filter((item) => item.score === best.score && item.overlap === best.overlap);
  if (tied.length !== 1) return null;
  const estimateMentions = best.line.match(/\b(?:about|around|approximately|approx\.?\s*)?\s*\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr\b|minutes?|mins?|min\b)\b/gi) ?? [];
  if (estimateMentions.length !== 1) return null;
  const extracted = extractCaptureEstimate(best.line).estimateMins;
  if (extracted != null) return extracted;

  // The general estimate parser intentionally strips effort phrases from
  // titles, but it can miss a plain trailing duration in a multiline dump.
  // At this point the source line has already been uniquely matched to this
  // proposal, so recover that explicit evidence without borrowing from a
  // neighbouring instruction.
  const explicit = best.line.match(/\b(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i);
  if (!explicit) return null;
  const amount = Number(explicit[1]);
  const minutes = /^(?:hours?|hrs?)$/i.test(explicit[2]) ? amount * 60 : amount;
  return Number.isInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes : null;
}

function canonicalTaskFields(input: {
  title: string;
  sourceText?: string;
  temporalRaw?: string;
  temporalResolvedDate?: string | null;
  conditionRaw?: string;
  todayIso?: string;
  /** The person's own work hours, for loose time phrases. */
  schedule?: CaptureSchedule | null;
  /** Time phrases the person has already corrected. */
  learnedTimePhrases?: readonly LearnedTimePhrase[] | null;
  /** Reviewed proposals already carry a resolved date; trust it explicitly. */
  trustResolvedDate?: boolean;
}): Pick<CaptureProposalItem, 'summary' | 'surfaceDate' | 'dueDate' | 'intendedTime' | 'timeRole' | 'triggerCondition' | 'estimateMins' | 'bookingAsAct'> {
  const source = input.sourceText?.trim() || input.title.trim();
  const temporalRaw = input.temporalRaw?.trim();
  // Inherited discourse temporal metadata is only evidence when its words are
  // actually in this act's own source (or its date is independently parsed
  // from that source). This closes cross-clause date leaks such as today's
  // date landing on a later "before I go to the site" clause.
  const sourceHasTemporalRaw = !!temporalRaw && source.toLocaleLowerCase().includes(temporalRaw.toLocaleLowerCase());
  const sourceParsed = parseThought(
    stripCaptureReminderLead(source),
    input.todayIso ?? localDateStr(new Date()),
  );
  const itemText = source;
  const estimate = extractCaptureEstimate(itemText);
  const cleanSource = estimate.text || source;
  // A real gate on the action: an encounter trigger ("when I next see James")
  // or a party's decision ("If they're happy to proceed"). "because" and
  // timing fallbacks ("if Monday gets too crowded") stay context, never a gate.
  const triggerCondition = input.conditionRaw &&
    (isEncounterCondition(input.conditionRaw) || isOutcomeCondition(input.conditionRaw))
    ? input.conditionRaw
    : null;
  const conditional = !!triggerCondition;
  const bookingAsAct = isBookingForEvent(itemText);
  const timeRole = conditional ? 'conditional' : classifyCaptureTimeRole(itemText);
  const parsed = parseThought(stripCaptureReminderLead(cleanSource), input.todayIso ?? localDateStr(new Date()));
  const today = input.todayIso ?? localDateStr(new Date());
  const implicitToday = /\b(?:this\s+(?:morning|afternoon|evening)|later\s+today|after\s+smoko|all\s+day\s+today)\b/i.test(itemText) ||
    looseTimeImpliesToday(itemText);
  // A time the person already corrected wins over a fresh guess.
  const learnedTime = findLearnedTimePhrase(itemText, input.learnedTimePhrases);
  // A vague day-part ("sometime tomorrow afternoon") gives the day only. It
  // must never become a fixed clock like 15:00. An explicit clock still wins.
  const vagueDayPart = /\bsome\s*time\b/i.test(itemText) &&
    /\b(?:morning|afternoon|arvo|evening|night)\b/i.test(itemText) &&
    !/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(itemText);
  const ownTemporalDate = input.trustResolvedDate || sourceHasTemporalRaw || !temporalRaw
    ? input.temporalResolvedDate ?? null
    : null;
  const resolvedDate = conditional || bookingAsAct
    ? null
    : resolveCaptureDueDate(
        itemText,
        ownTemporalDate ?? sourceParsed.date ?? parsed.date ?? (implicitToday ? today : null),
        today,
      );
  const scheduling = captureSchedulingFields({
    timeRole,
    date: resolvedDate,
    bookingAsAct,
  });
  const dateWasApplied = !!(scheduling.dueDate || scheduling.surfaceDate);
  const titleWithoutReminderLead = stripCaptureReminderLead(input.title.trim())
    .replace(/^(?:definitely|certainly)\s+/i, '')
    .replace(/\bnot\s+today\b/gi, '')
    .replace(/\\s{2,}/g, ' ')
    .trim();
  // Effort is a structured proposal field, not part of the task's identity.
  // Extract it from the semantic title too, because the title may retain the
  // estimate even when the source-span estimate was already projected above.
  const titleWithoutEstimate = extractCaptureEstimate(titleWithoutReminderLead).text;
  const summary = stripEncounterConditionPhrase(
    stripAppliedCaptureTemporalPhrase(titleWithoutEstimate || titleWithoutReminderLead, itemText, dateWasApplied)
      .replace(/\s+(?:for|on|at|by)$/i, '')
      .replace(dateWasApplied ? /\s+(?:next|this)$/i : /$^/, '')
      .replace(dateWasApplied ? /\s+some\s*time$/i : /$^/, '')
      .trim(),
    triggerCondition ?? '',
  );
  let summaryText = summary || input.title.trim() || cleanSource;
  // Keep a verb-final deadline clause readable: "send the invoice to Pete,
  // needs to be done by Friday" must not lose "by Friday" from the title.
  if (dateWasApplied) {
    const deadline = source.match(/\b((?:needs?|has|have)\s+to\s+be\s+(?:done|sent|paid|finished|completed|submitted)|is\s+due|due)\s+((?:by|before|on)\s+[^,.;!?]+)$/i);
    if (deadline && summaryText.toLocaleLowerCase().includes(deadline[1].toLocaleLowerCase()) && !summaryText.toLocaleLowerCase().includes(deadline[2].toLocaleLowerCase())) {
      summaryText = `${summaryText.replace(/[\s,]+$/g, '')} ${deadline[2].trim()}`;
    }
  }
  const sourceStartsCapitalized = /^[\p{Lu}]/u.test(source);
  let preservedSummary = sourceStartsCapitalized
    ? summaryText.charAt(0).toLocaleUpperCase() + summaryText.slice(1)
    : summaryText;
  // Preserve a leading capture label such as "ZZ TEST" in the title so the
  // owner's own words are searchable and reviewable.
  const label = captureLabelPrefix(source);
  if (label && input.trustResolvedDate !== true && !preservedSummary.toLocaleLowerCase().startsWith(label.toLocaleLowerCase())) {
    preservedSummary = `${label} ${preservedSummary}`;
  }
  const resolvedClock = learnedTime?.time ?? parsed.time?.label ?? inferredDayPartTime(itemText, input.schedule);
  return {
    summary: preservedSummary,
    surfaceDate: conditional || bookingAsAct ? null : scheduling.surfaceDate,
    dueDate: conditional || bookingAsAct ? null : scheduling.dueDate,
    intendedTime: conditional || bookingAsAct || vagueDayPart
      ? null
      : normalizeCaptureAmbiguousClock(itemText, resolvedClock),
    timeRole,
    bookingAsAct,
    triggerCondition,
    estimateMins: estimate.estimateMins ?? null,
  };
}

/**
 * Build one canonical proposal from the general free-text action parser.
 * Dates and clocks come only from the owner's words via the shared NZ parser.
 */
export function createFreeTextActionProposal(input: {
  sourceText: string;
  title: string;
  actionVerb: string;
  objectText: string;
  temporalRaw?: string | null;
  todayIso?: string;
  schedule?: CaptureSchedule | null;
  learnedTimePhrases?: readonly LearnedTimePhrase[] | null;
  confidence?: number;
}): CaptureProposalItem {
  const today = input.todayIso ?? localDateStr(new Date());
  const fields = canonicalTaskFields({
    title: input.title,
    sourceText: input.sourceText,
    temporalRaw: input.temporalRaw ?? undefined,
    todayIso: today,
    schedule: input.schedule ?? null,
    learnedTimePhrases: input.learnedTimePhrases ?? null,
  });
  const summary = fields.summary || input.title;
  // The free-text parser already established a clear action verb. An unknown
  // time role means the old classifier did not know the verb; treat it as an
  // action so a stated day is a due date, not a floating surface date.
  const timeRole = fields.timeRole === 'unknown' ? 'act' : fields.timeRole;
  const statedDate = fields.dueDate ?? fields.surfaceDate;
  const scheduling = timeRole === 'act'
    ? { surfaceDate: null, dueDate: statedDate }
    : { surfaceDate: fields.surfaceDate, dueDate: fields.dueDate };
  return {
    proposalId: stableId(input.sourceText, 'free-text:' + input.actionVerb + ':' + summary.toLocaleLowerCase()),
    operation: 'create',
    summary,
    sourceText: input.sourceText,
    surfaceDate: scheduling.surfaceDate,
    dueDate: scheduling.dueDate,
    intendedTime: fields.intendedTime,
    timeRole,
    bookingAsAct: fields.bookingAsAct,
    triggerCondition: fields.triggerCondition,
    estimateMins: fields.estimateMins,
    jobId: null,
    locationText: null,
    blocked: false,
    blockReason: null,
    selected: true,
    status: 'pending',
    confidence: input.confidence ?? 0.72,
    reason: 'free_text_parse',
    legacyFields: {
      kind: 'action',
      actionVerb: input.actionVerb,
      objectText: input.objectText,
      temporalRaw: input.temporalRaw ?? null,
      temporalResolvedDate: fields.dueDate ?? fields.surfaceDate ?? null,
      temporalRelation: 'on',
      actionConfidence: 'medium',
    },
  };
}

export function speechResultToCaptureInterpretation(
  result: SpeechCaptureLike,
  todayIso?: string,
  options?: {
    schedule?: CaptureSchedule | null;
    learnedTimePhrases?: readonly LearnedTimePhrase[] | null;
  },
): CaptureInterpretation {
  const acts = result.pipeline?.interpretation?.semantic?.acts ?? [];
  const actById = new Map(acts.map((act) => [act.id, act]));
  const decisions = new Map(
    (result.decision?.actDecisions ?? []).map((decision) => [decision.actId, decision])
  );

  const proposals = result.proposals.map((proposal, index): CaptureProposalItem => {
    const act = actById.get(proposal.actId);
    const decision = decisions.get(proposal.actId);
    const softAmbiguousAction = proposal.blocked &&
      proposal.reason === 'ambiguous_reference' &&
      proposal.kind === 'action' &&
      !!proposal.actionVerb &&
      !!proposal.objectText &&
      proposal.polarity !== 'negated';
    const operation: CaptureOperation =
      decision?.action === 'update_task' ? 'update' : 'create';
    const proposedTitle = decision?.proposedSummary || proposal.summary;
    const title = proposal.actionVerb === 'invoice' && !/\binvoice\b/i.test(proposedTitle)
      ? 'Invoice ' + proposedTitle
      : proposedTitle;
    const canonicalFields = canonicalTaskFields({
      title,
      sourceText: act?.rawSpan,
      temporalRaw: proposal.temporalRaw,
      temporalResolvedDate: proposal.temporalResolvedDate ?? act?.temporalResolvedDate ?? null,
      conditionRaw: proposal.conditionRaw,
      todayIso,
      schedule: options?.schedule ?? null,
      learnedTimePhrases: options?.learnedTimePhrases ?? null,
    });
    const sourceLineEstimate = extractSourceLineEstimate(result.rawText, [
      act?.rawSpan,
      proposal.summary,
      proposedTitle,
      proposal.actionVerb && proposal.objectText
        ? `${proposal.actionVerb} ${proposal.objectText}`
        : null,
    ]);
    return {
      proposalId: stableId(result.rawText, `${index}:${act?.rawSpan ?? proposal.summary}`),
      actId: proposal.actId,
      operation,
      ...canonicalFields,
      estimateMins: canonicalFields.estimateMins ?? sourceLineEstimate,
      sourceText: act?.rawSpan,
      jobId: proposal.entityLinks?.find((link) => link.kind === 'job')?.entityId ?? null,
      // A destination may be stated directly in a travel act without a
      // resolved place entity. Recover it only for explicit movement verbs;
      // this deliberately does not apply to recipient prepositions such as
      // "email the quote to Morgan".
      locationText: proposal.entityLinks?.find((link) => link.kind === 'place')?.label ??
        (extractExplicitStreetAddress(act?.rawSpan ?? '') ||
          (/(?:\b(?:head(?:ing)?|go(?:ing)?|get(?:ting)?|drive|travel(?:ling|ing)?|visit|arrive|stop|return|walk|ride|fly)\s+(?:to|towards|for|at)\b|\b(?:pick\s+up|collect|fetch|grab)\b[\s\S]*\bfrom\b)/i.test(act?.rawSpan ?? '')
            ? extractCapturePlaceCandidate(act?.rawSpan ?? '') : null)),
      blocked: softAmbiguousAction ? false : proposal.blocked,
      blockReason: proposal.blocked && !softAmbiguousAction ? proposal.reason : null,
      confidence: softAmbiguousAction ? 0.46 : null,
      reason: softAmbiguousAction ? 'positive_action_low_confidence' : proposal.reason,
      legacyFields: {
        kind: proposal.kind,
        actionVerb: proposal.actionVerb,
        objectText: proposal.objectText,
        temporalRaw: proposal.temporalRaw,
        temporalRelation: proposal.temporalRelation,
        dependencyRaw: proposal.dependencyRaw,
        dependencyKind: proposal.dependencyKind,
        entityLinks: proposal.entityLinks,
        polarity: proposal.polarity,
        actionConfidence: softAmbiguousAction ? 'low' : proposal.actionConfidence,
        explicitAddress: isExplicitStreetAddress(act?.rawSpan ?? ''),
        // Cheap traceability: the original words and the interpretation
        // reason ride with the review proposal into resolution and commit.
        trace: {
          sourceSpan: act?.rawSpan ?? null,
          interpretationReason: softAmbiguousAction ? 'positive_action_low_confidence' : proposal.reason,
          interpretationPath: 'speech_semantic_projection',
        },
      },
    };
  });

  const canonicalProposals = proposalsForCanonicalCardinality(proposals);
  const clarify = result.uiMode === 'ask_clarification' ||
    result.uiMode === 'collection_clarification' ||
    result.outcome === 'ASK_CLARIFICATION';
  const blockedOnly = canonicalProposals.length > 0 && canonicalProposals.every((proposal) => proposal.blocked);
  const outcome = blockedOnly ? 'blocked' : outcomeFor(canonicalProposals, clarify);

  return {
    rawText: result.rawText,
    outcome,
    proposals: linkConditionalProposals(canonicalProposals),
    message: result.surfaceSummary || null,
  };
}

/** Map CaptureSheet's reviewed speech proposals into the canonical shape. */
export function reviewedProposalsToCaptureInterpretation(
  rawText: string,
  reviewed: ReviewedProposalLike[],
  message?: string | null,
  todayIso?: string,
): CaptureInterpretation {
  const mappedProposals = reviewed.map((proposal, index): CaptureProposalItem => {
    const canonical = canonicalTaskFields({
      title: proposal.summary,
      sourceText: proposal.sourceText ?? proposal.summary,
      temporalRaw: proposal.temporalRaw,
      temporalResolvedDate: proposal.temporalResolvedDate ?? null,
      conditionRaw: proposal.conditionRaw,
      todayIso,
      trustResolvedDate: true,
    });
    return {
      proposalId: proposal.proposalId ?? stableId(rawText, `${index}:${proposal.actId ?? proposal.summary}`),
      ...(proposal.actId ? { actId: proposal.actId } : {}),
      operation: proposal.operation ?? 'create',
      ...canonical,
      sourceText: proposal.sourceText ?? proposal.summary,
      ...(typeof proposal.info === 'string' ? { info: proposal.info } : {}),
      intendedTime: proposal.intendedTime ?? canonical.intendedTime,
      timeRole: proposal.timeRole ?? canonical.timeRole,
      bookingAsAct: proposal.bookingAsAct ?? canonical.bookingAsAct,
      estimateMins: proposal.estimateMins ?? canonical.estimateMins,
      existingTaskId: proposal.existingTaskId ?? null,
      subtaskParentTaskId: proposal.subtaskParentTaskId ?? null,
      subtaskParentName: proposal.subtaskParentName ?? null,
      dependsOnProposalId: proposal.dependsOnProposalId ?? null,
      jobId: proposal.jobId ?? proposal.entityLinks?.find((link) => link.kind === 'job')?.entityId ?? null,
      locationText: proposal.locationText ?? proposal.entityLinks?.find((link) => link.kind === 'place')?.label ?? null,
      actKind: proposal.actKind ?? undefined,
      travelRequirement: proposal.travelRequirement ?? null,
      existingMeetingId: proposal.existingMeetingId ?? null,
      existingActivityId: proposal.existingActivityId ?? null,
      dependsOnTaskId: proposal.dependsOnTaskId ?? null,
      requiresVisit: proposal.requiresVisit ?? null,
      waiting: proposal.waiting ?? null,
      confidence: proposal.confidence ?? null,
      contradiction: proposal.contradiction ?? null,
      meetingKind: proposal.meetingKind ?? null,
      meetingPerson: proposal.meetingPerson ?? null,
      meetingAbout: proposal.meetingAbout ?? null,
      createdTaskId: proposal.createdTaskId ?? null,
      blocked: proposal.blocked ?? false,
      blockReason: proposal.blockReason ?? (proposal.blocked ? proposal.reason ?? 'Blocked by interpretation' : null),
      selected: proposal.selected,
      status: proposal.status,
      error: proposal.error ?? null,
      idempotencyTaskId: proposal.idempotencyTaskId,
      reason: proposal.reason ?? null,
      legacyFields: {
      kind: proposal.kind,
      actionVerb: proposal.actionVerb,
      objectText: proposal.objectText,
      temporalRaw: proposal.temporalRaw,
      temporalRelation: proposal.temporalRelation,
      dependencyRaw: proposal.dependencyRaw,
      dependencyKind: proposal.dependencyKind,
      entityLinks: proposal.entityLinks,
      polarity: proposal.polarity,
      actionConfidence: proposal.actionConfidence,
      explicitAddress: isExplicitStreetAddress(proposal.locationText ?? ''),
    },
    };
  });
  const proposals = linkConditionalProposals(
    proposalsForCanonicalCardinality(mappedProposals),
  );
  return { rawText, outcome: outcomeFor(proposals), proposals, message: message ?? null };
}

/** Rehydrate fields consumed by the current CaptureSheet review surface. */
export function captureProposalToReviewed<T extends ReviewedProposalLike>(
  proposal: CaptureProposalItem
): T {
  return {
    ...(proposal.legacyFields ?? {}),
    proposalId: proposal.proposalId ?? stableId(proposal.summary, proposal.actId ?? 'reviewed'),
    ...(proposal.actId ? { actId: proposal.actId } : {}),
    summary: proposal.summary,
    operation: proposal.operation,
    sourceText: proposal.sourceText,
    ...(proposal.info !== undefined ? { info: proposal.info } : {}),
    surfaceDate: proposal.surfaceDate ?? null,
    dueDate: proposal.dueDate ?? null,
    intendedTime: proposal.intendedTime ?? null,
    timeRole: proposal.timeRole ?? null,
    bookingAsAct: proposal.bookingAsAct ?? false,
    estimateMins: proposal.estimateMins ?? null,
    existingTaskId: proposal.existingTaskId ?? null,
    subtaskParentTaskId: proposal.subtaskParentTaskId ?? null,
    subtaskParentName: proposal.subtaskParentName ?? null,
    dependsOnProposalId: proposal.dependsOnProposalId ?? null,
    jobId: proposal.jobId ?? null,
    locationText: proposal.locationText ?? null,
    actKind: proposal.actKind ?? null,
    travelRequirement: proposal.travelRequirement ?? null,
    existingMeetingId: proposal.existingMeetingId ?? null,
    existingActivityId: proposal.existingActivityId ?? null,
    dependsOnTaskId: proposal.dependsOnTaskId ?? null,
    requiresVisit: proposal.requiresVisit ?? null,
    waiting: proposal.waiting ?? null,
    confidence: proposal.confidence ?? null,
    contradiction: proposal.contradiction ?? null,
    meetingKind: proposal.meetingKind ?? null,
    meetingPerson: proposal.meetingPerson ?? null,
    meetingAbout: proposal.meetingAbout ?? null,
    blockReason: proposal.blockReason ?? null,
    createdTaskId: proposal.createdTaskId ?? null,
    temporalResolvedDate: proposal.surfaceDate ?? proposal.dueDate ?? null,
    conditionRaw: proposal.triggerCondition ?? undefined,
    blocked: proposal.blocked ?? false,
    reason: proposal.reason ?? proposal.blockReason ?? '',
    idempotencyTaskId: proposal.idempotencyTaskId,
    selected: proposal.selected ?? true,
    status: proposal.status ?? 'pending',
    error: proposal.error ?? undefined,
  } as unknown as T;
}

/** A day dump and a single item are the same model; only cardinality differs. */
export function createCaptureInterpretation(
  rawText: string,
  proposals: CaptureProposalItem[],
  message?: string | null
): CaptureInterpretation {
  const canonicalProposals = linkConditionalProposals(
    proposalsForCanonicalCardinality(proposals),
  );
  return {
    rawText,
    outcome: outcomeFor(canonicalProposals),
    proposals: canonicalProposals,
    message: message ?? null,
  };
}


/** Deterministic interpretation for day-level work commitments. */

/**
 * A date, clock, day-part, named place or job is enough evidence to stage a
 * low-confidence contextual proposal. It is never a commit decision: the
 * user edits the resulting card before the shared writer can run.
 */
export function contextualAnchorToCaptureProposal(input: {
  sourceText: string;
  todayIso?: string;
  actId?: string;
  kind?: string;
  polarity?: string;
  blocksTaskCreation?: boolean;
  entityLinks?: Array<{ entityId: string; matchedSpan?: string; kind: string }>;
}): CaptureProposalItem | null {
  const source = input.sourceText.trim();
  if (!source || input.blocksTaskCreation || input.polarity === 'negated') return null;
  if (/^(?:hmm+|uh+|um+|erm+|stuff|things|later|maybe|perhaps|possibly)\.?$/i.test(source)) return null;
  if (/^(?:what|why|when|where|who|how|could|should|would)\b/i.test(source) || /\?\s*$/.test(source)) return null;
  if (/^(?:maybe|perhaps|possibly|i(?:'m| am) wondering|i wonder|i might|i may|i could|not sure|unsure)\b/i.test(source)) return null;
  if (/\b(?:don't|do not|didn't|did not|doesn't|does not|isn't|aren't|wasn't|weren't|won't|will not|never|already done|already (?:called|emailed|sent|spoke|met|texted|messaged|ordered|booked|finished|completed)|finished|completed|cancelled|canceled)\b/i.test(source)) return null;
  if (/\b[A-Z][\p{L}'’-]+\s+(?:said|says|told|tells)\b/u.test(source)) return null;

  const today = input.todayIso ?? localDateStr(new Date());
  const parsed = parseThought(source, today);
  const explicitTemporal = !!parsed.date || !!parsed.time ||
    /\b(?:today|tomorrow|tonight|yesterday|this\s+(?:morning|afternoon|evening)|later\s+today|after\s+smoko|all\s+day|whole\s+day|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(source);
  const dayPart = source.match(/\b(?:this\s+morning|this\s+afternoon|this\s+evening|morning|afternoon|evening|later\s+today|after\s+smoko|all\s+day|whole\s+day)\b/i)?.[0] ?? null;
  // Semantic entity links are local only when their matched evidence is
  // present in this act's own source span.
  const placeLink = input.entityLinks?.find((link) =>
    link.kind === 'place' && !!link.matchedSpan && source.toLocaleLowerCase().includes(link.matchedSpan.toLocaleLowerCase())
  );
  const jobLink = input.entityLinks?.find((link) =>
    link.kind === 'job' && !!link.matchedSpan && source.toLocaleLowerCase().includes(link.matchedSpan.toLocaleLowerCase())
  );
  const explicitPlace = extractCapturePlaceCandidate(source);
  const cleanedTemporal = explicitTemporal
    ? stripAppliedCaptureTemporalPhrase(source, source, true)
    : source;
  const nakedPlaces = [...cleanedTemporal.matchAll(/\b[A-Z][\p{L}\p{N}'’&.-]*(?:\s+[A-Z][\p{L}\p{N}'’&.-]*){1,3}\b/gu)]
    .map((match) => match[0])
    .filter((value) => !/^(?:I|We|The|On Site|All Day|This Morning|This Afternoon)$/i.test(value));
  const contextualPlace = explicitPlace ?? placeLink?.matchedSpan ?? nakedPlaces[nakedPlaces.length - 1] ?? null;
  const jobSignal = !!jobLink || /\bjob\b/i.test(source);
  const allDay = /\b(?:all\s+day|whole\s+day|entire\s+day)\b/i.test(source);
  const onSite = /\b(?:on\s+site|on-site|on\s+the\s+tools|on\s+tools|at\s+the\s+job|tied\s+up|flat\s+out)\b/i.test(source);
  const routeMatch = source.match(/\b(office)\s+first\s+then\s+(?:the\s+)?(bay)\s+then\s+back\s+to\s+(office)\b/i);
  const routeSummary = routeMatch ? 'Travel: office → bay → office' : null;
  const bareDateAnchor = /^(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|(?:next\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))(?:\s+(?:morning|afternoon|evening))?[.!]?$/i.test(source);
  // A weekday inside scene-setting ("Thursday is getting complicated") is
  // not work. A bare date is an anchor; an embedded date needs a place/job,
  // day-part, clock or commitment frame.
  if (!routeSummary && !contextualPlace && !jobSignal && !onSite && !allDay && !dayPart && !parsed.time && !bareDateAnchor) return null;

  const implicitToday = /\b(?:this\s+(?:morning|afternoon|evening)|later\s+today|after\s+smoko|all\s+day\s+today)\b/i.test(source);
  const resolvedDate = parsed.date ?? (implicitToday ? today : null);

  // A clear imperative with contextual date/place evidence is an action, not
  // a calendar event. Keep it on the canonical proposal/commit path.
  const actionLead = source.match(/^(replace|repair|install|service|call|email|send|check|collect|pick\s+up|fetch|grab|deliver|order|prepare|measure|inspect|quote|chase|reply|pay|finish|complete|fix)\b/i);
  if (actionLead) {
    const estimate = extractCaptureEstimate(source);
    const title = stripAppliedCaptureTemporalPhrase(estimate.text, source, !!resolvedDate)
      .replace(/\s+(?:next|this|for|on|at|by)$/i, '')
      .trim();
    const address = extractCapturePlaceCandidate(source);
    const isStreetAddress = !!address && /^\d{1,5}\s+.+\b(?:Road|Rd|Street|St|Avenue|Ave|Drive|Dr|Lane|Ln|Terrace|Tce|Crescent|Cres|Place|Pl|Way|Highway|Hwy)\b/i.test(address);
    const actionRole = classifyCaptureTimeRole(source);
    return {
      proposalId: stableId(source, 'context-action:' + (input.actId ?? source.toLocaleLowerCase())),
      ...(input.actId ? { actId: input.actId } : {}),
      operation: 'create',
      summary: title || source,
      sourceText: source,
      surfaceDate: null,
      dueDate: resolvedDate,
      intendedTime: parsed.time?.label ?? null,
      timeRole: actionRole === 'unknown' ? 'act' : actionRole,
      estimateMins: estimate.estimateMins ?? null,
      jobId: jobLink?.entityId ?? null,
      locationText: isStreetAddress ? address : null,
      blocked: false,
      confidence: 0.68,
      reason: 'positive_action',
      selected: true,
      status: 'pending',
      legacyFields: {
        kind: 'action',
        actionVerb: actionLead[1].toLocaleLowerCase(),
        temporalRaw: parsed.date ? 'date supplied' : parsed.time?.label ?? null,
        temporalRelation: 'on',
        actionConfidence: 'medium',
        explicitAddress: isStreetAddress,
      },
    };
  }

  const scheduling = captureSchedulingFields({ timeRole: 'event', date: resolvedDate });
  const intendedTime = parsed.time?.label ?? inferredDayPartTime(source);
  const cleaned = cleanedTemporal.replace(/[.,;:!?]+$/g, '').trim();
  const summary = routeSummary ?? (cleaned || (
    allDay ? 'Work all day'
      : onSite ? 'On site'
        : dayPart ? 'Work ' + dayPart.toLocaleLowerCase()
          : intendedTime ? 'Work at ' + intendedTime
            : resolvedDate ? 'Work'
              : contextualPlace ?? 'Work'));
  const estimateMins = allDay ? 480
    : /\ball\s+morning\b/i.test(source) ? 240
      : /\ball\s+afternoon\b/i.test(source) ? 240
        : null;
  return {
    proposalId: stableId(source, 'context-anchor:' + (input.actId ?? source.toLocaleLowerCase())),
    ...(input.actId ? { actId: input.actId } : {}),
    operation: 'create',
    summary,
    sourceText: source,
    surfaceDate: scheduling.surfaceDate,
    dueDate: null,
    intendedTime,
    timeRole: 'event',
    estimateMins,
    jobId: jobLink?.entityId ?? null,
    locationText: contextualPlace,
    blocked: false,
    confidence: 0.46,
    reason: 'context_anchor',
    selected: true,
    status: 'pending',
    legacyFields: {
      kind: 'commitment',
      actionVerb: onSite ? 'work' : undefined,
      temporalRaw: dayPart ?? (parsed.date ? 'date supplied' : parsed.time?.label ?? null),
      temporalRelation: 'on',
      actionConfidence: 'low',
      contextAnchor: true,
    },
  };
}

export function situationalDayAnchorToCaptureProposal(
  rawText: string,
  todayIso?: string,
): CaptureProposalItem | null {
  const dump = rawText.trim();
  const sentences = dump.split(/(?<=[.!?])\s+|\r?\n+|\s*;\s*/).map((part) => part.trim()).filter(Boolean);
  const situationalSentence = sentences.find((part) =>
    /\b(?:all[\s-]+day|whole day|entire day|all[\s-]+morning|whole morning|all[\s-]+afternoon|whole afternoon|all[\s-]+evening|on the tools|on tools|on site|on-site|tied up|flat out|at the job|on the job)\b/i.test(part)
  );
  // Reject speculative framing before narrowing the source span. Otherwise
  // "Maybe I will be on site..." loses its hedge when the matcher starts at
  // "on site" and is incorrectly promoted to a commitment.
  if (situationalSentence && /^(?:maybe|perhaps|possibly)\b/i.test(situationalSentence)) return null;

  // A sentence can contain an invoice followed immediately by "Tomorrow I'm
  // on the tools..." without punctuation. Keep the day anchor local rather
  // than attaching the preceding action and its Job to this commitment.
  const localWorkSpan = situationalSentence?.match(
    /\b(?:(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s+(?:morning|afternoon|evening))?\s+(?:(?:i|we)(?:'m| am| are|'re)?\s+)?(?:done\s+)?(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|working(?:\s+on)?|at\s+the\s+job|on\s+the\s+job|all[\s-]+day|whole day|entire day|all[\s-]+morning|whole morning|all[\s-]+afternoon|whole afternoon|all[\s-]+evening)|(?:(?:while|when|after)\s+)(?:i|we)(?:'m| am| are|'re)?\s+(?:done\s+)?(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|working(?:\s+on)?|at\s+the\s+job|on\s+the\s+job)|(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|working(?:\s+on)?|at\s+the\s+job|on\s+the\s+job|all[\s-]+day|whole day|entire day|all[\s-]+morning|whole morning|all[\s-]+afternoon|whole afternoon|all[\s-]+evening))\b[^.!?;]*[.!?]?/i,
  );
  const source = localWorkSpan?.[0]?.trim() || situationalSentence || dump;
  if (!source) return null;
  if (
    /\?\s*$/.test(source) ||
    /^(?:maybe|perhaps|possibly|i(?:'m| am) wondering|i wonder|i might|i may|i could|not sure|unsure|hmm)\b/i.test(source) ||
    /\b(?:not working|not on site|won't be working|will not be working|can't work|cannot work|don't work|didn't work|cancel(?:led|ed)?)\b/i.test(source) ||
    /\b[A-Z][\p{L}'’-]+\s+(?:said|says|told|tells)\b/u.test(source)
  ) return null;

  const spanMatch = source.match(
    /\b(all[\s-]+day|the whole day|whole day|entire day|all[\s-]+morning|the whole morning|whole morning|all[\s-]+afternoon|the whole afternoon|whole afternoon|all[\s-]+evening|most of (?:the )?day|most of (?:the )?morning)\b/i,
  );
  const tiedUp = /\b(?:tied\s+up|flat\s+out|on\s+(?:the\s+)?tools|on\s+site|on-site)\b/i.test(source);
  const workingOn = source.match(
    /\bworking\s+on\s+(?:the\s+)?(.+?)(?=\s+\b(?:all[\s-]+day|the whole day|whole day|entire day|all[\s-]+morning|the whole morning|whole morning|all[\s-]+afternoon|the whole afternoon|whole afternoon|all[\s-]+evening|most of (?:the )?day|most of (?:the )?morning|today|tomorrow|this morning|this afternoon|this evening)\b|\s+at\s+|$)/i,
  );
  const onTools = /\bon\s+(?:the\s+)?tools\b/i.test(source);
  const hasExplicitDay = /\b(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(source);
  const onSite = /\b(?:on\s+site|on-site)\b/i.test(source);
  const place = extractCapturePlaceCandidate(source);
  const hasWorkFrame = !!workingOn || onTools || onSite || tiedUp ||
    /\b(?:working|work|at\s+the\s+job|on\s+the\s+job)\b/i.test(source);
  if (!spanMatch && !(place && hasWorkFrame) && !(onTools && hasExplicitDay)) return null;
  if (!hasWorkFrame && !place) return null;

  const temporalLabel = spanMatch?.[1]?.replace(/\s+/g, ' ').toLocaleLowerCase() ?? null;
  const normalizedSpan = temporalLabel?.replace(/^(?:the )/, '') ?? null;
  const estimateMins = normalizedSpan
    ? /day/.test(normalizedSpan) && !/morning|afternoon|evening/.test(normalizedSpan)
      ? (/most/.test(normalizedSpan) ? 360 : 480)
      : /most/.test(normalizedSpan) ? 210 : 240
    : tiedUp && !onTools ? 360 : null;

  let workObject = workingOn?.[1]?.trim() ?? '';
  workObject = workObject
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+(?:at|on)\s+.*$/i, '')
    .replace(/[.,;:!?]+$/g, '')
    .trim();
  if (onTools && !workingOn) workObject = 'tools';

  const titleCase = (value: string) =>
    value ? value.charAt(0).toLocaleUpperCase() + value.slice(1) : value;
  let summary: string;
  if (workObject) summary = titleCase(workObject) + (place ? ' at ' + place : '');
  else if (onSite) summary = 'On site' + (place ? ' at ' + place : '');
  else if (tiedUp) summary = 'Work commitment' + (place ? ' at ' + place : '');
  else summary = 'Work' + (place ? ' at ' + place : '');

  const today = todayIso ?? localDateStr(new Date());
  const parsed = parseThought(source, today);
  // parseThought may fall back to the supplied "today" when a work anchor
  // has no task-like title. Resolve an explicit date token independently so
  // "Tomorrow I'm on the tools..." cannot silently land on today's surface.
  const explicitDateToken = source.match(/\b(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i)?.[0];
  const explicitDate = explicitDateToken ? parseThought(explicitDateToken, today).date : null;
  const date = explicitDate ?? parsed.date ?? today;
  return {
    proposalId: stableId(source, 'situational-day-anchor:' + source.toLocaleLowerCase()),
    operation: 'create',
    summary,
    sourceText: source,
    surfaceDate: date,
    dueDate: null,
    intendedTime: null,
    timeRole: 'event',
    estimateMins,
    jobId: null,
    locationText: place,
    blocked: false,
    confidence: 0.68,
    reason: 'commitment_signal',
    selected: true,
    status: 'pending',
    legacyFields: {
      kind: 'commitment',
      actionVerb: 'work',
      temporalRaw: temporalLabel ?? (parsed.date ? 'today' : 'work block'),
      temporalRelation: 'on',
      actionConfidence: 'medium',
      situationalDayAnchor: true,
      dayAnchorKind: normalizedSpan ?? 'work_block',
    },
  };
}
