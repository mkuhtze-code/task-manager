/**
 * Compose SemanticUtterance from normalised text + detector evidence.
 * Acts are the primary unit; modifiers attach per-act.
 * Optional Dokkit context enables entity linking without inventing entities.
 */

import type { NormalisationResult, TemporalReference } from '../types';
import { extractActionClauses } from '../multiClause';
import { detectPolarity, isActionNegated } from './polarity';
import { buildCorrectionChain, isDiscourseActually } from './correctionChain';
import { applyCorrectionsToClause } from './correctionsSemantic';
import { extractCondition, extractDependency, isActionWithCondition, isEncounterCondition } from './conditions';
import { resolveReferencesInActs } from './references';
import type { SpeechUnderstandingContext } from './context';
import {
  resolveTemporalOverlaps,
  temporalForClause,
  relationFromTemporal,
} from './temporalSpans';
import { applySafetyToUtterance, textLevelSafety } from './safety';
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

const ACTION_VERB_RE =
  /\b(call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|compare|save|sketch|find\s+out|find|add|put|measure|photograph|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|serviced|sort|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b/i;
const SPECULATIVE_CUE_RE =
  /^(?:maybe|perhaps|possibly|i(?:'m| am) wondering(?: whether)?|i wonder(?: whether)?|i think|i might|i may|i could|not sure|unsure|hmm)\b/i;
const INDEPENDENT_COMMITMENT_START_RE =
  /^i\s+(?:(?:also|probably|should|need\s+to|have\s+to|must|have\s+got\s+to|promised|said\s+i['’]d|told)\s+)/i;


// Broad day/week organisation is scene-setting context, not an executable
// "get" task. Keep the target bounded to temporal scopes so concrete work
// such as "get the materials sorted" remains an action.
const DAY_PLANNING_FRAME_RE =
  /^\s*(?:(?:i|we)\s+)?(?:(?:really\s+)?(?:(?:need|want|have)\s+to|should)\s+)?get\s+(?:today|tomorrow|tonight|(?:the|my)\s+day|(?:the|my)\s+week|week\s+ahead|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:sorted|organised|organized|planned|straight|under\s+control|back\s+on\s+track)\b/i;

const REPORTED_RE = /\b([A-Z][a-z]+)\s+(?:said|says|told|tells)\b/;

function splitClauses(text: string): string[] {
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
    .split(/(?<=[.!?])\s+|\s+—\s+|\s+;\s+|\s+\bbut\b\s+|\s+\band\s+(?=tell\b|ask\b)|\s*,\s*wait,?\s+|\s+\bOh,?\s+and\b\s+|\s+\bSo\s+(?:let'?s|lets)\b\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts;
  if (multi.length >= 2) return multi.map((c) => c.raw.trim());
  return text.trim() ? [text.trim()] : [];
}

function classifyClause(span: string, temporals: TemporalReference[], sourceSpan: string = span): SemanticAct {
  const evidence: SemanticAct['evidence'] = [];
  const { text: correctedSpan, steps: localCorrections } = applyCorrectionsToClause(span);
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

  // Keep the two-word verification frame intact even when normalisation or
  // surrounding clause punctuation makes the broad verb matcher ambiguous.
  const findOutImperative = /^\s*(?:please\s+)?find\s+out\b/i.test(correctedSpan);
  const actionVerbMatch = findOutImperative
    ? correctedSpan.match(/\bfind\s+out\b/i)
    : correctedSpan.match(ACTION_VERB_RE);
  const hasActionVerb = !!actionVerbMatch;
  const isDayPlanningFrame = DAY_PLANNING_FRAME_RE.test(correctedSpan.trim());
  const condition = extractCondition(correctedSpan);
  const dependency = extractDependency(correctedSpan);
  const userDefinedTermFrame =
    /^\s*i\s+call\s+.+?\s+(?:a|an)\s+[“"][^”"]+[”"]\s*$/i.test(sourceSpan.trim());
  const explicitNonCommitment =
    /^\s*not\s+a\s+task\b/i.test(sourceSpan) ||
    /^\s*when\s+[^,.!?]{2,50},\s*(?:please\s+)?remind\s+me\s+to\b/i.test(correctedSpan) ||
    (/^\s*remind\s+me\s+that\b/i.test(correctedSpan) && /\b(?:unsure|not\s+sure|uncertain)\b/i.test(correctedSpan));
  const thirdPartySpeculation =
    /^\s*(?:[\p{L}][\p{L}'’\-]*|someone|somebody|they|he|she)\s+(?:might|may|could|should\s+probably)\s+(?:call|email|send|check|inspect|review|order|book|prepare|write|repair)\b/iu.test(sourceSpan.trim());

  if (explicitNonCommitment || thirdPartySpeculation) {
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({ signal: explicitNonCommitment ? 'explicit_non_commitment' : 'third_party_speculation', source: 'compose' });
  } else if (userDefinedTermFrame) {
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({ signal: 'definition_not_task', source: 'compose' });
  } else if (isDayPlanningFrame) {
    kind = 'observation';
    blocksTaskCreation = true;
    evidence.push({ signal: 'day_planning_context', source: 'compose' });
  } else if (
    /^\s*(?:do(?!\s+not\b)|does|did|can|could|should|would|what|when|where|who|why|how|is|are)\b/i.test(
      correctedSpan
    ) ||
    /\?\s*$/.test(correctedSpan)
  ) {
    kind = 'question';
    blocksTaskCreation = true;
    evidence.push({ signal: 'question_form', source: 'compose' });
  } else if (REPORTED_RE.test(correctedSpan)) {
    kind = 'reported_speech';
    const m = correctedSpan.match(REPORTED_RE);
    sourceSpeaker = m?.[1];
    blocksTaskCreation = true;
    evidence.push({ signal: 'reported_speech', source: 'compose', span: sourceSpeaker });
  } else if (
    /\b(?:don't\s+worry|no\s+need\s+anymore|forget\s+(?:that|it)|leave\s+it)\b/i.test(correctedSpan)
  ) {
    kind = 'retraction';
    blocksTaskCreation = true;
    evidence.push({ signal: 'retraction', source: 'compose' });
  } else if (/\b(?:i\s+said\s+no|don't\s+want\s+to|nah,?\s+leave)\b/i.test(correctedSpan)) {
    kind = 'refusal';
    blocksTaskCreation = true;
    evidence.push({ signal: 'refusal', source: 'compose' });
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
    actionVerb = findOutImperative ? 'find out' : (actionVerbMatch?.[1] ?? actionVerbMatch?.[0])?.toLowerCase().replace(/\s+/g, ' ');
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
      } else {
        blocksTaskCreation = true;
        evidence.push({ signal: 'conditional_blocks_auto', source: 'conditions' });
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
        .replace(/^[,.\s]+/, '')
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
        .slice(0, 80);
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
    rawSpan: sourceSpan,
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

export function composeSemanticUtterance(
  rawText: string,
  normalisation?: NormalisationResult,
  context?: SpeechUnderstandingContext | null
): SemanticUtterance {
  const normalisedText = normalisation?.normalisedText ?? rawText.trim();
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


  if (acts.some((a) => a.kind === 'retraction')) {
    acts = acts.map((a) =>
      a.kind === 'action'
        ? {
            ...a,
            blocksTaskCreation: true,
            evidence: [...a.evidence, { signal: 'retracted_by_later_clause', source: 'compose' }],
          }
        : a
    );
  }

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
