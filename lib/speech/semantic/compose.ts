/**
 * Compose SemanticUtterance from normalised text + detector evidence.
 * Acts are the primary unit; modifiers attach per-act.
 * Optional Dokkit context enables entity linking without inventing entities.
 */

import type { NormalisationResult, TemporalReference } from '../types';
import { ACTION_VERB_RE, ACTION_VERB_SOURCE_INNER, startsWithActionVerb } from '../verbs';
import { extractActionClauses } from '../multiClause';
import { detectPolarity, isActionNegated } from './polarity';
import { buildCorrectionChain, isDiscourseActually } from './correctionChain';
import { applyCorrectionsToClause } from './correctionsSemantic';
import { extractCondition, extractDependency, isActionWithCondition, isEncounterCondition } from './conditions';
import { resolveReferencesInActs } from './references';
import { CORRECTION_CUE_SOURCE, CORRECTION_CUE_START_RE } from './correctionCues';
import type { SpeechUnderstandingContext } from './context';
import {
  resolveTemporalOverlaps,
  temporalForClause,
  relationFromTemporal,
} from './temporalSpans';
import { applySafetyToUtterance, textLevelSafety } from './safety';
import { isPoliteReminderRequest } from './requestFrames';
import {
  applyDiscourseSupersession,
  reclassifyPastTenseObservations,
} from './discourse';
import {
  makeActId,
  type SemanticAct,
  type SemanticUtterance,
  type ActKind,
} from './types';

const SPECULATIVE_CUE_RE =
  /^(?:maybe|perhaps|possibly|i(?:'m| am) wondering(?: whether)?|i wonder(?: whether)?|i think|i might|i may|i could|not sure|unsure|hmm)\b/i;
const INDEPENDENT_COMMITMENT_START_RE =
  /^i\s+(?:(?:also|probably|should|need\s+to|have\s+to|must|have\s+got\s+to|promised|said\s+i['’]d|told)\s+)/i;


// Broad day/week organisation is scene-setting context, not an executable
// "get" task. Keep the target bounded to temporal scopes so concrete work
// such as "get the materials sorted" remains an action.
const DAY_PLANNING_FRAME_RE =
  /^\s*(?:(?:i|we)\s+)?(?:(?:really\s+)?(?:(?:need|want|have)\s+to|should)\s+)?get\s+(?:today|tomorrow|tonight|(?:the|my)\s+day|(?:the|my)\s+week|week\s+ahead|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:sorted|organised|organized|planned|straight|under\s+control|back\s+on\s+track)\b/i;

// A reported speaker can be a name, a role ("the client"), or a possessive
// ("my boss"). First person is excluded: "I said I'd send it" is the user's
// own commitment, not reported speech.
const REPORTED_SUBJECT_SOURCE =
  "(?!(?:i|we)\\b)(?:[\\p{L}][\\p{L}'’\\-]*(?:\\s+[\\p{L}][\\p{L}'’\\-]*){0,3})";
const REPORTED_SPEECH_RE = new RegExp(
  `^\\s*${REPORTED_SUBJECT_SOURCE}\\s+(?:(?:has|have)\\s+)?(?:said|says|told|tells|mentioned|explained)\\b`,
  'iu'
);
// "Ravi asked me to send it" reports a request. It is not the user's task.
const REPORTED_REQUEST_RE = new RegExp(
  `^\\s*${REPORTED_SUBJECT_SOURCE}\\s+(?:(?:has|have)\\s+)?(?:asked|told|wants?|wanted|requested|needs?|needed)\\s+(?:me|us)\\s+(?:to\\b|that\\s+i\\b)`,
  'iu'
);

function reportedSpeaker(span: string): string | undefined {
  return span
    .match(
      new RegExp(
        `^\\s*(${REPORTED_SUBJECT_SOURCE})\\s+(?:(?:has|have)\\s+)?(?:said|says|told|tells|mentioned|explained|asked|wants?|wanted|requested|needs?|needed)\\b`,
        'iu'
      )
    )?.[1]
    ?.trim();
}

const CLAUSE_SPLIT_RE = new RegExp(
  `(?<=[.!?])\\s+|\\s*—\\s*(?!(?:${CORRECTION_CUE_SOURCE})\\b)|\\s+;\\s+|\\s+\\bbut\\b\\s+|\\s+\\band\\s+(?=tell\\b|ask\\b)|\\s*,\\s*wait,?\\s+|\\s+\\bOh,?\\s+and\\b\\s+|\\s+\\bSo\\s+(?:let'?s|lets)\\b\\s+`,
  'i'
);

// "either issue a contract or order materials" names two separate commitments
// that share one frame. Lose the split and the second option disappears. Repeat
// the shared frame onto each option before the normal clause splitter runs, so
// each option keeps its own subject and any condition that came before it.
const EITHER_OR_RE = /\beither\s+(.+?)\s+or\s+(.+?)(?=[.!?](?:\s|$)|$)/i;
const EITHER_OR_PREFIX_LIMIT = 140;

function expandEitherOrClauses(text: string): string {
  return text.replace(
    EITHER_OR_RE,
    (match: string, leftRaw: string, rightRaw: string, offset: number) => {
      const left = leftRaw.trim();
      const right = rightRaw.trim();
      if (!startsWithActionVerb.test(left) || !startsWithActionVerb.test(right)) return match;
      const sentenceStart = Math.max(
        text.lastIndexOf('. ', offset),
        text.lastIndexOf('? ', offset),
        text.lastIndexOf('! ', offset),
        text.lastIndexOf('\n', offset),
      ) + 1;
      const prefix = text.slice(sentenceStart, offset).trimStart();
      if (prefix.length > EITHER_OR_PREFIX_LIMIT) return match;
      return `${left}. ${prefix}${right}`;
    },
  );
}

function splitClauses(text: string): string[] {
  text = expandEitherOrClauses(text);
  const multi = extractActionClauses(text);
  if (multi.length >= 2 && multi.every((c) => c.raw.trim())) {
    // Reject multi results that still glue multiple sentences into one clause
    // Only reject if one clause still contains multiple sentence terminators
    const looksGlued = multi.some(
      (c) => (c.raw.match(/[.!?]/g) ?? []).length >= 2
    );
    if (!looksGlued) return multi.map((c) => c.raw.trim());
  }
  const parts = text
    .split(CLAUSE_SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts;
  if (multi.length >= 2) return multi.map((c) => c.raw.trim());
  return text.trim() ? [text.trim()] : [];
}

const COUNTERFACTUAL_CLAUSE_RE =
  /\b(?:if\s+i\s+ever|if\s+we\s+ever|i['’]d|we['’]d|i\s+would|we\s+would|would\s+have|could\s+have|might\s+have|one\s+day|some\s+day|someday)\b/i;

// "Can you find a time…?" asks the listener to act. It is a request, not a
// question about a fact. A request to report a fact ("tell me whether…",
// "tell me when…") stays a question.
function isPoliteRequest(span: string, hasActionVerb: boolean): boolean {
  if (!hasActionVerb) return false;
  if (!/^\s*(?:can|could|would|will)\s+you(?:\s+please)?\b/i.test(span)) return false;
  if (/\b(?:remind|tell|inform)\s+me\s+(?:whether|if|what|where|when|who|why|how)\b/i.test(span)) {
    return false;
  }
  return true;
}

// "I told them I'd check" reports the speaker's own commitment. The committed
// action is "check"; the report frame is not its object. Third-party reports
// stay reported speech and are classified before this matters.
const FIRST_PERSON_REPORT_FRAME_RE =
  /^\s*(?:i|we)\s+(?:told|tell|tells|have\s+told|already\s+told)\s+(?:them|him|her|you|the\s+[\p{L}'-]+|[\p{L}][\p{L}'’-]*)\s+(?:that\s+)?(?=(?:i|we)(?:'d|'ll|’d|’ll|\s+would|\s+will)\b)/iu;

function stripFirstPersonReportFrame(value: string): string {
  return value.replace(FIRST_PERSON_REPORT_FRAME_RE, '').replace(/^\s+/, '');
}

// "... check, not that we'd do it" adds a limit. It is not part of the act's
// wording, and it must never read as a commitment to do the thing.
function stripTrailingLimit(value: string): string {
  return value.replace(/,?\s*not\s+(?:that|whether)\b[^.!?]*/i, '').trim();
}

// "If they're happy to proceed, then I need to issue a contract" splits at the
// commitment frame "I need to", leaving the condition as its own act. The
// condition describes the action that follows it, so attach it there. Only a
// preamble that ends in "then" is merged; a bare "If X" stays its own act.
function attachLeadingConditionActs(acts: SemanticAct[]): SemanticAct[] {
  const merged: SemanticAct[] = [];
  for (let index = 0; index < acts.length; index += 1) {
    const act = acts[index];
    const next = acts[index + 1];
    if (
      act.kind === 'condition' &&
      act.condition &&
      next &&
      next.kind === 'action' &&
      next.polarity !== 'negated' &&
      /\bthen\s*$/i.test(act.rawSpan.trim())
    ) {
      merged.push({
        ...next,
        condition: next.condition ?? act.condition,
        evidence: [
          ...next.evidence,
          { signal: 'condition_preamble_attached', source: 'compose', span: act.condition.raw },
        ],
      });
      index += 1;
      continue;
    }
    merged.push(act);
  }
  return merged;
}

function classifyClause(span: string, temporals: TemporalReference[], sourceSpan: string = span): SemanticAct {
  const evidence: SemanticAct['evidence'] = [];
  const { text: correctedSpan, steps: localCorrections } = applyCorrectionsToClause(
    stripTrailingLimit(stripFirstPersonReportFrame(span))
  );
  // The act's own wording excludes the limit; the limit stays in the dump as
  // review evidence, not as a task claim.
  const actSpan = stripTrailingLimit(sourceSpan);
  // A priority-only negation modifies urgency; it does not negate the action.
  // Keep this scoped to the exact construction so ordinary negated actions stay blocked.
  const urgencyOnlyModifier = /\bbut\s+don['’]t\s+make\s+that\s+urgent\b/i.test(correctedSpan);
  let polarityHit = detectPolarity(correctedSpan);
  if (urgencyOnlyModifier && /\border\b/i.test(correctedSpan)) {
    polarityHit = { ...polarityHit, polarity: 'positive' };
  }
  let kind: ActKind = 'unknown';
  let blocksTaskCreation = false;
  let actionVerb: string | undefined;
  let sourceSpeaker: string | undefined;
  let confidence: SemanticAct['confidence'] = 'medium';

  const hasActionVerb = ACTION_VERB_RE.test(correctedSpan);
  // A subject-led stative clause ("The third draft feels stronger") reports a
  // state. It is not an imperative, even when a word in its subject is also a
  // verb ("draft").
  const stativeObservation =
    /^(?:the|a|an|my|our|your|their|his|her|this|that|these|those)\b/i.test(correctedSpan.trim()) &&
    /\b(?:feels?|seems?|looks?|sounds?|appears?)\b/i.test(correctedSpan);
  // "I'm not asking you to book it" reports a question, not a request. The
  // embedded action must never become a task.
  const negatedRequest = /\b(?:not|never|isn'?t|aren'?t|wasn'?t|weren'?t|didn'?t)\s+(?:ask|asking|tell|telling|request|requesting|want|wanting|need|needing)\s+(?:you|him|her|them|us)?\s*to\b/i.test(correctedSpan);
  const isDayPlanningFrame = DAY_PLANNING_FRAME_RE.test(correctedSpan.trim());
  const condition = extractCondition(correctedSpan);
  const dependency = extractDependency(correctedSpan);
  const explicitNonCommitment =
    /^\s*not\s+a\s+task\b/i.test(sourceSpan) ||
    /^\s*when\s+[^,.!?]{2,50},\s*(?:please\s+)?remind\s+me\s+to\b/i.test(correctedSpan) ||
    (/^\s*remind\s+me\s+that\b/i.test(correctedSpan) && /\b(?:unsure|not\s+sure|uncertain)\b/i.test(correctedSpan));
  const thirdPartySpeculation =
    /^\s*(?:[\p{L}][\p{L}'’\-]*|someone|somebody|they|he|she)\s+(?:might|may|could|should\s+probably)\s+(?:call|email|send|check|inspect|review|order|book|prepare|write|repair)\b/iu.test(sourceSpan.trim());

  if (explicitNonCommitment || thirdPartySpeculation || negatedRequest || stativeObservation) {
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({
      signal: explicitNonCommitment
        ? 'explicit_non_commitment'
        : negatedRequest
          ? 'negated_request'
          : stativeObservation
            ? 'stative_observation'
            : 'third_party_speculation',
      source: 'compose',
    });
  } else if (isDayPlanningFrame) {
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({ signal: 'day_planning_context', source: 'compose' });
  } else if (
    // "Can you find a time…?" is a request in question form, not a question.
    !isPoliteRequest(correctedSpan, hasActionVerb) &&
    // A polite reminder is a request, not a question. "remind me whether"
    // does not match the frame and still falls through to question.
    !isPoliteReminderRequest(correctedSpan) &&
    (/^\s*(?:do|does|did|can|could|should|would|what|when|where|who|why|how|is|are)\b/i.test(
      correctedSpan
    ) ||
    /\?\s*$/.test(correctedSpan))
  ) {
    kind = 'question';
    blocksTaskCreation = true;
    evidence.push({ signal: 'question_form', source: 'compose' });
  } else if (REPORTED_SPEECH_RE.test(correctedSpan) || REPORTED_REQUEST_RE.test(correctedSpan)) {
    kind = 'reported_speech';
    sourceSpeaker = reportedSpeaker(correctedSpan);
    blocksTaskCreation = true;
    evidence.push({ signal: 'reported_speech', source: 'compose', span: sourceSpeaker });
  } else if (
    /\b(?:don't\s+worry|no\s+need(?:\s+(?:for\s+)?(?:that|it))?\s+anymore|forget\s+(?:that|it)|leave\s+it)\b/i.test(
      correctedSpan
    )
  ) {
    kind = 'retraction';
    blocksTaskCreation = true;
    evidence.push({ signal: 'retraction', source: 'compose' });
  } else if (/\b(?:i\s+said\s+no|don't\s+want\s+to|nah,?\s+leave)\b/i.test(correctedSpan)) {
    kind = 'refusal';
    blocksTaskCreation = true;
    evidence.push({ signal: 'refusal', source: 'compose' });
  } else if (/\bleave\b[^.?!;]{0,60}\b(?:alone|where\s+it\s+is|as\s+it\s+is|as\s+is)\b/i.test(correctedSpan)) {
    // "Otherwise leave the booking alone" and "leave the meeting where it is"
    // are do-not-change instructions, not work.
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({ signal: 'leave_alone', source: 'compose' });
  } else if (
    /\b(?:hasn't|haven't|didn't|was\s+happy|still\s+hasn't|noticed)\b/i.test(correctedSpan) &&
    !/\b(?:need\s+to|i(?:'ll| will))\b/i.test(correctedSpan)
  ) {
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({ signal: 'observation', source: 'compose' });
  } else if (
    /^\s*(?:maybe|perhaps|possibly|i(?:'m| am) wondering|i wonder|i think|i might|i may|i could|not sure|unsure|hmm)\b/i.test(sourceSpan.trim())
  ) {
    // A speculative thought containing an action verb is not itself a task
    // commitment. Keep the hedge authoritative within its clause; independent
    // commitment frames are segmented before classification.
    kind = 'unknown';
    blocksTaskCreation = true;
    evidence.push({ signal: 'thinking_aloud', source: 'compose' });
  } else if (hasActionVerb) {
    kind = 'action';
    const vm = correctedSpan.match(ACTION_VERB_RE);
    actionVerb = vm?.[1]?.toLowerCase();
    evidence.push({ signal: 'action_verb', source: 'compose', span: actionVerb });
    if (polarityHit.polarity === 'negated' || (!urgencyOnlyModifier && isActionNegated(correctedSpan))) {
      blocksTaskCreation = true;
      evidence.push({ signal: 'negated_action', source: 'polarity' });
    }
    if (condition && isActionWithCondition(correctedSpan, true)) {
      evidence.push({ signal: 'condition_attached', source: 'conditions', span: condition.raw });
      if (condition.kind === 'because') {
        // A causal explanation is useful context, not a gate on the user's
        // action. Preserve it without converting the commitment into a
        // conditional proposal (e.g. "move groceries to Friday because...").
        evidence.push({ signal: 'causal_context_attached', source: 'conditions', span: condition.raw });
      } else if (condition.kind === 'when' && isEncounterCondition(condition.raw)) {
        evidence.push({ signal: 'event_trigger_attached', source: 'conditions', span: condition.raw });
      } else if (COUNTERFACTUAL_CLAUSE_RE.test(correctedSpan)) {
        // "If I ever moved..., I'd learn..." is not a commitment.
        blocksTaskCreation = true;
        evidence.push({ signal: 'counterfactual_blocks_auto', source: 'conditions' });
      } else {
        // A clear imperative with a real trigger stays a proposal. The
        // condition travels on the act, and capture still requires review.
        evidence.push({ signal: 'conditional_attached', source: 'conditions', span: condition.raw });
      }
    }
    if (dependency) {
      evidence.push({ signal: 'dependency_attached', source: 'conditions', span: dependency.raw });
    }
  } else if (condition && !hasActionVerb) {
    kind = 'condition';
    blocksTaskCreation = true;
    evidence.push({ signal: 'conditional', source: 'compose' });
  } else if (/^(?:yep|yes|yeah|ok|okay)\b/i.test(correctedSpan.trim())) {
    kind = 'confirmation';
    blocksTaskCreation = true;
  } else if (/\b(?:maybe|might|not\s+sure|wondering|hmm)\b/i.test(correctedSpan)) {
    kind = 'unknown';
    blocksTaskCreation = true;
    evidence.push({ signal: 'thinking_aloud', source: 'compose' });
  }

  let objectText: string | undefined;
  if (actionVerb) {
    const parts = correctedSpan.split(new RegExp(`\\b${actionVerb}\\b`, 'i'));
    const after = parts.slice(1).join(actionVerb);
    if (after) {
      const travelSequence = /^(?:go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending)$/i.test(actionVerb);
      const afterLead = after.replace(/^(?:\s+me\s+to\b|\s+)/i, '');
      const withObjectLead = travelSequence
        ? afterLead
        : afterLead.replace(/^\s*to\s+(?=(?:the|a|an)\b)/i, '');
      const cleanedObject = withObjectLead
        // Preserve ordered travel/site sequences such as "to the office first
        // before heading to Mellons Bay"; before/after are dependencies here,
        // not disposable condition tails.
        .replace(travelSequence
          ? /\b(?:if|unless|when)\b[\s\S]*$/i
          : /\b(?:if|unless|when|after|before|once|until)\b[\s\S]*$/i, '')
        // ", not that we'd do it" limits the promise; it is not the object.
        .replace(/,\s*not\s+(?:that|whether)\b[\s\S]*$/i, '')
        // The same limit can follow the verb directly ("check, not that..."
        // becomes "check not that..." after filler removal).
        .replace(/^not\s+(?:that|whether)\b[\s\S]*$/i, '')
        .replace(/^[,.\s]+/, '')
        // A clause boundary can leave a separator on the object.
        .replace(/[,;:\s]+$/, '')
        .trim();
      // Preserve the promised recipient when the action is expressed as
      // "I promised Sarah I'd send her the proposal". The recipient occurs
      // before the action verb, so a verb-only suffix would otherwise drop it.
      const promisedRecipient = parts[0].match(
        /\bpromised\s+([A-Z][a-z]+)\s+(?:that\s+)?(?:i(?:'d|’d|'ll|’ll|\s+will))\s*$/i
      )?.[1];
      objectText = [promisedRecipient, cleanedObject.replace(/^(?:her|him|them)\s+/i, '')]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 500);
    }
  }

  const temporal = temporalForClause(correctedSpan, temporals);
  const temporalRelation = relationFromTemporal(correctedSpan, temporal);
  if (temporal) {
    evidence.push({
      signal: `temporal:${temporal.kind}`,
      source: 'temporalSpans',
      span: temporal.raw,
    });
  }

  if (isDiscourseActually(correctedSpan) && kind === 'unknown') {
    evidence.push({ signal: 'discourse_actually', source: 'compose' });
  }

  for (const c of localCorrections) {
    evidence.push({
      signal: `correction:${c.facet}`,
      source: 'correctionsSemantic',
      span: `${c.from}→${c.to}`,
    });
  }

  if (kind === 'unknown' || blocksTaskCreation) confidence = 'low';
  if (localCorrections.length > 0 && kind === 'action' && !blocksTaskCreation) confidence = 'medium';

  return {
    id: makeActId(),
    kind,
    // Preserve source wording for discourse guards; extract fields from normalized text.
    rawSpan: actSpan,
    polarity: polarityHit.polarity,
    actionVerb,
    objectText,
    sourceSpeaker,
    temporalRaw: temporal?.raw,
    temporalRelation,
    temporalResolvedDate: temporal?.resolvedDate ?? null,
    condition,
    dependency,
    corrections: localCorrections.length ? localCorrections : undefined,
    evidence,
    confidence,
    blocksTaskCreation,
  };
}

// Dash corrections are merged before splitting. Comma corrections stay with
// applyCorrectionsToClause, which records the from→to step and its facet.
const CORRECTION_SEPARATOR_RE = /\s*—\s*|\s+-\s+/;
const CORRECTION_LEAD_RE = /^(?:(?:call|make)\s+it|use|change\s+(?:it|that)\s+to)\b[,\s]*/i;
const VALUE_PHRASE_RE =
  /^(?:the|a|an|my|your|his|her|our|their|this|that|these|those|next|last)\b/i;
const SLOT_PREPOSITION_RE = /\b(in|on|at|to|from|into|for|with)\s+([^,;]+)$/i;
// A correction value can be quoted with straight or curly marks. Speech
// transcripts use both, so accept either pair and keep the speaker's marks.
const QUOTED_VALUE_AT_START_RE = /^(?:"[^"]+"|“[^”]+”|'[^']+'|‘[^’]+’)/;
const QUOTED_VALUE_AT_END_RE = /(?:"[^"]+"|“[^”]+”|'[^']+'|‘[^’]+’)\s*$/;
const QUOTED_VALUE_FULL_RE = /^(?:"[^"]+"|“[^”]+”|'[^']+'|‘[^’]+’)$/;

function stripCorrectionLead(tail: string): string {
  let out = tail.trim();
  for (let i = 0; i < 4; i += 1) {
    // "sorry, I meant Anika" has two cues in a row. Strip both, in any order.
    const next = out
      .replace(CORRECTION_CUE_START_RE, '')
      .replace(CORRECTION_LEAD_RE, '')
      .trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

/** Take the replacement value and leave any following clause in place. */
function takeCorrectionValue(tail: string): { value: string; rest: string } | null {
  const quoted = tail.match(QUOTED_VALUE_AT_START_RE);
  if (quoted) return { value: quoted[0], rest: tail.slice(quoted[0].length).trim() };
  const cut = tail.search(/,\s*(?:and|but|then|so|because|which|who)\b|;|\.(?:\s|$)/i);
  const value = (cut >= 0 ? tail.slice(0, cut) : tail).trim().replace(/[,\s]+$/, '');
  const rest = cut >= 0 ? tail.slice(cut).trim() : '';
  return value ? { value, rest } : null;
}

function isValuePhrase(value: string): boolean {
  if (QUOTED_VALUE_FULL_RE.test(value)) return true;
  if (VALUE_PHRASE_RE.test(value)) return true;
  if (/^\d/.test(value)) return true;
  // A single token is a name, day, or number; a multi-word phrase of names is
  // also a value ("New Plymouth"). A verb phrase is not.
  if (!/\s/.test(value)) return true;
  return value.split(/\s+/).every((word) => /^[A-Z]/.test(word));
}

/** Replace the last value-like span in the clause head, not the whole clause. */
// "the one by the museum" uses "one" for the head noun of the phrase it
// replaces. Put that noun back, so a corrected destination keeps its kind:
// "the hotel near the station" becomes "the hotel by the museum".
function keepReplacedHeadNoun(originalValue: string, replacement: string): string {
  const demonstrative = replacement.match(/^((?:the|a|an)\s+)one\b([\s\S]*)$/i);
  if (!demonstrative) return replacement;
  const head = originalValue.match(
    /^(?:the|a|an|my|your|his|her|our|their|this|that|these|those)\s+([\p{L}][\p{L}'’-]*)/iu,
  )?.[1];
  if (!head) return replacement;
  return `${demonstrative[1]}${head}${demonstrative[2]}`;
}

function replaceLastValue(head: string, value: string): string | null {
  const quoted = head.match(QUOTED_VALUE_AT_END_RE);
  if (quoted && quoted.index !== undefined) {
    return head.slice(0, quoted.index) + value;
  }

  const slot = head.match(SLOT_PREPOSITION_RE);
  if (slot && slot.index !== undefined && slot[2].trim().split(/\s+/).length <= 6) {
    const corrected = keepReplacedHeadNoun(slot[2].trim(), value);
    return `${head.slice(0, slot.index)}${slot[1]} ${corrected}`;
  }

  // "Meet Sam at 3—sorry, 4": the final token is the value. Reject a verb
  // phrase, because an action correction is a new act, not a value swap.
  const last = head.match(/(\S+)\s*$/);
  if (last && last.index !== undefined && !/\s/.test(value)) {
    return head.slice(0, last.index) + value;
  }
  return null;
}

function applyOneSpokenCorrection(text: string): string {
  const separator = text.match(CORRECTION_SEPARATOR_RE);
  if (!separator || separator.index === undefined) return text;
  const tail = text.slice(separator.index + separator[0].length);
  if (!CORRECTION_CUE_START_RE.test(tail)) return text;

  const replacement = takeCorrectionValue(stripCorrectionLead(tail));
  if (!replacement || !isValuePhrase(replacement.value)) return text;

  const head = text.slice(0, separator.index);
  const replaced = replaceLastValue(head, replacement.value);
  if (!replaced) return text;

  const rest = replacement.rest.replace(/^instead\b[,\s]*/i, '');
  return `${replaced}${rest ? ` ${rest}` : ''}`
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// When a correction replaces a whole action ("Run the tests first—no, inspect
// the config first"), keep only the replacement action. The superseded act is
// retracted, not a sibling task. Value corrections (a date, a name, a place)
// keep the action and are handled below, because their replacement does not
// start with a verb.
// Only "no" retracts a whole act. "Actually" is used for additive revisions in
// this product ("Call Mark—actually, email Sarah" keeps both acts), so it must
// not silently delete the earlier commitment.
const ACTION_REPLACEMENT_RE = new RegExp(
  `^(.{3,120}?)\\s*(?:—|–|,)\\s*(?:no|nope|nah)\\s*[,;:—-]?\\s*((?:${ACTION_VERB_SOURCE_INNER})\\b[\\s\\S]+)$`,
  'i'
);

function applyActionReplacementCorrection(text: string): string {
  const match = text.match(ACTION_REPLACEMENT_RE);
  if (!match) return text;
  const head = match[1].trim();
  // "Call Ben. Actually, send the report" is a new sentence, not a correction
  // of the sentence before it. Only a marker inside one sentence retracts.
  if (/[.!?]\s*$/.test(head)) return text;
  const replacement = match[2].trim();
  return replacement === text.trim() ? text : replacement;
}

// A spoken correction replaces an earlier value. Keep only the final value,
// as the corpus policy requires, before clauses are split. The replaced span
// is found by shape (quoted value, prepositional slot, final token), so the
// rule is not tied to one sentence.
function applySpokenCorrection(text: string): string {
  let out = applyActionReplacementCorrection(text);
  for (let i = 0; i < 3; i += 1) {
    const next = applyOneSpokenCorrection(out);
    if (next === out) break;
    out = next;
  }
  return out;
}

export function composeSemanticUtterance(
  rawText: string,
  normalisation?: NormalisationResult,
  context?: SpeechUnderstandingContext | null
): SemanticUtterance {
  rawText = applySpokenCorrection(rawText);
  const normalisedText = applySpokenCorrection(normalisation?.normalisedText ?? rawText.trim());
  const rawTemporals = normalisation?.temporals ?? [];
  const temporals = resolveTemporalOverlaps(normalisedText || rawText, rawTemporals);

  const clauses = splitClauses(normalisedText || rawText);
  const sourceClauses = splitClauses(rawText);
  const classifiedClauses = clauses.length ? clauses : [normalisedText || rawText];
  const sourceAligned = sourceClauses.length === classifiedClauses.length;
  const leadingSpeculation = rawText.trim().match(SPECULATIVE_CUE_RE)?.[0];

  let acts = classifiedClauses.map((c, index) => {
    let sourceSpan = sourceAligned ? sourceClauses[index] : c;

    // Segmentation can isolate a leading hedge as a no-action discourse span
    // ("Maybe" / "I'm wondering whether") immediately before "I should...".
    // Carry that source cue onto only the next commitment-starting clause.
    if (sourceAligned && index > 0) {
      const previousSource = sourceClauses[index - 1].trim();
      if (
        SPECULATIVE_CUE_RE.test(previousSource) &&
        !ACTION_VERB_RE.test(previousSource) &&
        !/[.!?]\s*$/.test(previousSource) &&
        INDEPENDENT_COMMITMENT_START_RE.test(sourceSpan.trim())
      ) {
        sourceSpan = `${previousSource} ${sourceSpan}`;
      }
    }

    // When normalized segmentation differs from source segmentation, retain a
    // leading source hedge on the first normalized clause rather than losing it.
    if (
      !sourceAligned &&
      index === 0 &&
      leadingSpeculation &&
      !SPECULATIVE_CUE_RE.test(sourceSpan.trim())
    ) {
      sourceSpan = `${leadingSpeculation} ${sourceSpan}`;
    }

    return classifyClause(c, temporals, sourceSpan);
  });


  // A retraction is scoped in applyDiscourseSupersession. It must not block
  // every earlier action: "Draft a reply, but leave it unsent" retracts the
  // send, not the draft.

  acts = attachLeadingConditionActs(acts);
  acts = resolveReferencesInActs(acts, context);
  acts = reclassifyPastTenseObservations(acts);
  acts = applyDiscourseSupersession(acts);

  const fromNorm = buildCorrectionChain(normalisation?.corrections ?? []);
  const fromActs = acts.flatMap((a) => a.corrections ?? []);
  const correctionChain = [
    ...fromNorm,
    ...fromActs.map((c, i) => ({ ...c, order: fromNorm.length + i })),
  ];

  const pre = textLevelSafety(rawText);
  const hasPositiveAct = acts.some(
    (a) => a.kind === 'action' && a.polarity !== 'negated' && !a.blocksTaskCreation
  );

  let u: SemanticUtterance = {
    rawText,
    normalisedText,
    acts,
    correctionChain,
    // No executable action means there is nothing safe to create. Keep
    // this true for deferred, negated, speculative and observation-only input.
    mustNotCreateTask: pre.mustNotCreateTask || (acts.length > 0 && !hasPositiveAct),
    requiresConfirmation: pre.requiresConfirmation,
    reasons: [...pre.reasons],
    confidence: acts.every((a) => a.confidence === 'high')
      ? 'high'
      : acts.some((a) => a.confidence === 'low')
        ? 'low'
        : 'medium',
  };

  if (acts.some((a) => a.requiresClarification)) {
    u.requiresConfirmation = true;
    u.reasons = [...u.reasons, 'ambiguous_reference'];
  }

  u = applySafetyToUtterance(u);
  return u;
}

export function canProposeTask(u: SemanticUtterance): boolean {
  // Act-level only: a negated sibling must not suppress an independent positive act.
  return u.acts.some(
    (a) => a.kind === 'action' && a.polarity !== 'negated' && !a.blocksTaskCreation
  );
}

export function positiveActionActs(u: SemanticUtterance): SemanticAct[] {
  return u.acts.filter(
    (a) => a.kind === 'action' && a.polarity !== 'negated' && !a.blocksTaskCreation
  );
}
