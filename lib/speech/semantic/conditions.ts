/**
 * Structure conditions and dependencies on acts — never promote them to tasks.
 */

import type { Confidence } from '../types';
import type { SemanticCondition, SemanticDependency } from './types';

export function extractEncounterConditionText(clause: string): string | null {
  const match = clause.match(/\b(?:when|once|(?:the\s+)?next\s+time)\s+(?:(?:i|we)\s+)?(?:next\s+)?(?:see|meet|speak\s+to|talk\s+to|run\s+into|bump\s+into)\s+[^,.!?]{1,60}/i);
  return match?.[0]?.trim() ?? null;
}

export function isEncounterCondition(value: string): boolean {
  return extractEncounterConditionText(value) !== null;
}

// A party's decision gates the action: "if they're happy to proceed", "if the
// supplier confirms". A time hedge such as "if Monday gets too crowded" is a
// fallback for when, not a gate on whether, so it stays ordinary context.
const OUTCOME_PARTY_SOURCE =
  "(?:they|them|he|she|we)\\b|the\\s+(?:client|customer|supplier|owner|builder|engineer|agent|landlord|tenant|council|company)\\b";
const OUTCOME_WORD_SOURCE =
  "(?:happy|okay|ok|fine|good|ready|keen|agree|agrees|agreed|approve|approves|approved|accept|accepts|accepted|confirm|confirms|confirmed|sign|signs|signed|go(?:es)?\\s+ahead|says?\\s+yes|wants?\\s+(?:it|to\\s+proceed))\\b";
const OUTCOME_CONDITION_RE = new RegExp(
  `^\\s*(?:if|unless)\\s+(?:${OUTCOME_PARTY_SOURCE})[\\s\\S]{0,60}?\\b${OUTCOME_WORD_SOURCE}`,
  'i',
);

export function isOutcomeCondition(value: string): boolean {
  return OUTCOME_CONDITION_RE.test(value);
}

export function extractCondition(clause: string): SemanticCondition | undefined {
  const encounter = extractEncounterConditionText(clause);
  if (encounter) return { raw: encounter, kind: 'when', confidence: 'medium' };
  const becauseM = clause.match(/\bbecause\s+(.{3,80}?)(?=,|[.!?]|$)/i);
  if (becauseM) {
    return { raw: becauseM[0].trim(), kind: 'because', confidence: 'medium' };
  }
  const ifM = clause.match(/\bif\s+(.{3,80}?)(?=,|[.!?]|$)/i);
  if (ifM) {
    return { raw: ifM[0].trim(), kind: 'if', confidence: 'medium' };
  }
  const unlessM = clause.match(/\bunless\s+(.{3,80}?)(?=,|[.!?]|$)/i);
  if (unlessM) {
    return { raw: unlessM[0].trim(), kind: 'unless', confidence: 'medium' };
  }
  const onceM = clause.match(/\bonce\s+(.{3,60}?)(?=,|[.!?]|$)/i);
  if (onceM) return { raw: onceM[0].trim(), kind: 'when', confidence: 'low' };
  const nextTimeM = clause.match(/\b(?:the\s+)?next\s+time\s+(.{3,60}?)(?=,|[.!?]|$)/i);
  if (nextTimeM) return { raw: nextTimeM[0].trim(), kind: 'when', confidence: 'low' };
  const whenM = clause.match(/\bwhen\s+(.{3,60}?)(?=,|[.!?]|$)/i);
  if (whenM && !/^\s*when\s+(?:monday|tuesday|wednesday|thursday|friday)/i.test(clause)) {
    return { raw: whenM[0].trim(), kind: 'when', confidence: 'low' };
  }
  return undefined;
}

export function extractDependency(clause: string): SemanticDependency | undefined {
  const afterM = clause.match(/\bafter\s+(?:i\s+)?(.{3,60}?)(?=$|[.!?])/i);
  if (afterM && !/\bafter\s+lunch\b/i.test(clause)) {
    return { raw: afterM[0].trim(), kind: 'after', confidence: 'medium' };
  }
  const beforeM = clause.match(/\bbefore\s+(?:i\s+)?(.{3,60}?)(?=$|[.!?])/i);
  if (beforeM && !/\bbefore\s+lunch\b/i.test(clause)) {
    return { raw: beforeM[0].trim(), kind: 'before', confidence: 'medium' };
  }
  const onceM = clause.match(/\bonce\s+(.{3,60}?)(?=$|[.!?])/i);
  if (onceM) {
    return { raw: onceM[0].trim(), kind: 'once', confidence: 'medium' };
  }
  const untilM = clause.match(/\buntil\s+(.{3,60}?)(?=$|[.!?])/i);
  if (untilM) {
    return { raw: untilM[0].trim(), kind: 'until', confidence: 'medium' };
  }
  return undefined;
}

export function isActionWithCondition(clause: string, hasActionVerb: boolean): boolean {
  if (!hasActionVerb) return false;
  return /\b(?:if|unless|when|once|because|next\s+time)\b/i.test(clause);
}
