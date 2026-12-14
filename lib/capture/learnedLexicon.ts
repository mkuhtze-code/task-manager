/**
 * Learned capture lexicon — one deterministic learning layer for every capture
 * path (typed text and speech transcripts).
 *
 * Evidence in, rules out. No model call, no network, no clock.
 *
 * The contract:
 *
 * - A rule is only usable when it has enough evidence and an unambiguous target.
 * - One spoken form maps to one preferred form. Conflicting equal-evidence
 *   targets are dropped, never guessed.
 * - Longest spoken form wins at the same position.
 * - Replacement is a single left-to-right pass, so rules cannot chain.
 * - Whole tokens only. A learned word never rewrites part of a longer word.
 * - The output is a list sorted the same way for the same input, so two runs
 *   of the same evidence produce byte-identical rules.
 *
 * This module learns from stored evidence. It never decides that evidence is
 * true; promotion (for example, user acceptance) happens before it is called.
 */

import type { PersonalLanguageModel } from '@/lib/speech/types';
import type { CaptureSpeechCorrectionEntry } from './speechDictionary';

export type LearnedLexiconOrigin =
  | 'explicit_correction'
  | 'accepted_correction'
  | 'name_alias'
  | 'repeated_usage';

/** What a learned rule corrects. Display and review metadata only. */
export type LearnedLexiconKind = 'word' | 'name' | 'job' | 'place' | 'time';

export const LEARNED_KINDS: LearnedLexiconKind[] = ['word', 'name', 'job', 'place', 'time'];

export type LearnedLexiconRule = {
  /** Normalised spoken form: lower case, single spaces. */
  spoken: string;
  /** Preferred form as stored by the learner. */
  preferred: string;
  origin: LearnedLexiconOrigin;
  /** Defaults to 'word' when the evidence does not say. */
  kind: LearnedLexiconKind;
  evidence: number;
  /** Whole-token pattern parts used for matching. */
  tokens: string[];
};

export type LearnedLexiconRejectionReason =
  | 'too_short'
  | 'identity'
  | 'insufficient_evidence'
  | 'conflict'
  | 'over_limit';

export type LearnedLexiconRejection = {
  spoken: string;
  preferred: string;
  origin: LearnedLexiconOrigin;
  reason: LearnedLexiconRejectionReason;
};

/** Canonical evidence shape shared by client and server entry points. */
export type LearnedLexiconEvidence = {
  spoken: string;
  preferred: string;
  origin: LearnedLexiconOrigin;
  evidence: number;
  kind?: LearnedLexiconKind;
};

export type LearnedLexicon = {
  rules: LearnedLexiconRule[];
  rejected: LearnedLexiconRejection[];
};

export type LearnedLexiconApplication = {
  text: string;
  applied: Array<{ spoken: string; preferred: string; origin: LearnedLexiconOrigin }>;
};

/** A short token such as "st" is too easy to collide with real language. */
export const MIN_SPOKEN_CHARS = 4;
/** Upper bound keeps the matcher fast and the evidence list reviewable. */
export const MAX_LEARNED_RULES = 200;
/** An explicit correction is user-stated evidence. */
export const EXPLICIT_EVIDENCE_MIN = 1;
/** A guess from ordinary use needs repeated agreement. */
export const OBSERVED_EVIDENCE_MIN = 3;
/** A user-accepted correction is as strong as an explicit correction. */
export const ACCEPTED_EVIDENCE = 3;

const ORIGIN_PRIORITY: Record<LearnedLexiconOrigin, number> = {
  explicit_correction: 0,
  accepted_correction: 1,
  name_alias: 2,
  repeated_usage: 3,
};

export function normaliseLearnedPhrase(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function phraseTokens(value: string): string[] {
  return (value.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [])
    .map((token) => token.toLocaleLowerCase())
    .filter(Boolean);
}

function tokenSignature(tokens: string[]): string {
  return tokens.join(' ').replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Locale-independent comparison keeps ordering identical on every machine. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

type Candidate = {
  spoken: string;
  preferred: string;
  origin: LearnedLexiconOrigin;
  kind: LearnedLexiconKind;
  evidence: number;
  tokens: string[];
};

function candidate(input: {
  spoken: string;
  preferred: string;
  origin: LearnedLexiconOrigin;
  kind?: LearnedLexiconKind;
  evidence: number;
}): Candidate | null {
  const preferred = input.preferred.trim();
  const tokens = phraseTokens(input.spoken);
  const spoken = tokens.join(' ');
  if (!preferred || !tokens.length) return null;
  return {
    spoken,
    preferred,
    origin: input.origin,
    kind: input.kind ?? 'word',
    evidence: Math.max(0, Math.floor(input.evidence)),
    tokens,
  };
}

/**
 * Build the deterministic rule list from stored evidence.
 *
 * Deterministic: the result depends only on the supplied evidence, never on
 * its input order, the clock, or randomness.
 */
export function buildLearnedLexicon(input: {
  model?: PersonalLanguageModel | null;
  acceptedCorrections?: readonly CaptureSpeechCorrectionEntry[] | null;
  /** Rules already stored by the device model; used by server entry points. */
  storedRules?: readonly LearnedLexiconEvidence[] | null;
}): LearnedLexicon {
  const candidates: Candidate[] = [];

  for (const entry of input.model?.vocabulary ?? []) {
    const origin: LearnedLexiconOrigin =
      entry.source === 'explicit_correction' ? 'explicit_correction' : 'repeated_usage';
    const item = candidate({
      spoken: entry.spoken,
      preferred: entry.preferred,
      origin,
      kind: entry.kind,
      evidence: entry.evidenceCount,
    });
    if (item) candidates.push(item);
  }

  for (const alias of input.model?.nameAliases ?? []) {
    const item = candidate({
      spoken: alias.spoken,
      preferred: alias.canonical,
      origin: 'name_alias',
      kind: alias.kind ?? 'name',
      evidence: alias.evidenceCount,
    });
    if (item) candidates.push(item);
  }

  for (const entry of input.acceptedCorrections ?? []) {
    const item = candidate({
      spoken: entry.source_token,
      preferred: entry.target_token,
      origin: 'accepted_correction',
      evidence: ACCEPTED_EVIDENCE,
    });
    if (item) candidates.push(item);
  }

  for (const rule of input.storedRules ?? []) {
    const item = candidate({
      spoken: rule.spoken,
      preferred: rule.preferred,
      origin: rule.origin,
      kind: rule.kind,
      evidence: rule.evidence,
    });
    if (item) candidates.push(item);
  }

  const rejected: LearnedLexiconRejection[] = [];
  const groups = new Map<string, Candidate[]>();

  for (const item of candidates) {
    if (tokenSignature(item.tokens).length < MIN_SPOKEN_CHARS) {
      rejected.push({
        spoken: item.spoken,
        preferred: item.preferred,
        origin: item.origin,
        reason: 'too_short',
      });
      continue;
    }
    if (normaliseLearnedPhrase(item.preferred) === item.spoken) {
      rejected.push({
        spoken: item.spoken,
        preferred: item.preferred,
        origin: item.origin,
        reason: 'identity',
      });
      continue;
    }
    const minimum =
      item.origin === 'repeated_usage' ? OBSERVED_EVIDENCE_MIN : EXPLICIT_EVIDENCE_MIN;
    if (item.evidence < minimum) {
      rejected.push({
        spoken: item.spoken,
        preferred: item.preferred,
        origin: item.origin,
        reason: 'insufficient_evidence',
      });
      continue;
    }
    const list = groups.get(item.spoken) ?? [];
    list.push(item);
    groups.set(item.spoken, list);
  }

  const rules: LearnedLexiconRule[] = [];

  for (const [spoken, list] of [...groups.entries()].sort(([a], [b]) => compare(a, b))) {
    const strongest = Math.max(...list.map((item) => item.evidence));
    const top = list.filter((item) => item.evidence === strongest);
    const targets = new Set(top.map((item) => normaliseLearnedPhrase(item.preferred)));
    if (targets.size !== 1) {
      for (const item of list) {
        rejected.push({
          spoken: item.spoken,
          preferred: item.preferred,
          origin: item.origin,
          reason: 'conflict',
        });
      }
      continue;
    }
    const winner = [...top].sort((a, b) =>
      ORIGIN_PRIORITY[a.origin] - ORIGIN_PRIORITY[b.origin] ||
      compare(a.preferred, b.preferred),
    )[0];
    rules.push({
      spoken,
      preferred: winner.preferred,
      origin: winner.origin,
      kind: winner.kind,
      evidence: winner.evidence,
      tokens: winner.tokens,
    });
  }

  rules.sort((a, b) =>
    b.tokens.length - a.tokens.length ||
    b.spoken.length - a.spoken.length ||
    compare(a.spoken, b.spoken) ||
    compare(a.preferred, b.preferred),
  );

  const kept = rules.slice(0, MAX_LEARNED_RULES);
  for (const rule of rules.slice(MAX_LEARNED_RULES)) {
    rejected.push({
      spoken: rule.spoken,
      preferred: rule.preferred,
      origin: rule.origin,
      reason: 'over_limit',
    });
  }

  return { rules: kept, rejected };
}

function escapeToken(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rulePattern(rule: LearnedLexiconRule): string {
  // Word-boundary lookarounds rather than \b, which is ASCII-only and would
  // mis-handle names with accents or non-Latin letters.
  return `(?<![\\p{L}\\p{N}])${rule.tokens.map(escapeToken).join('\\s+')}(?![\\p{L}\\p{N}])`;
}

/**
 * Apply learned rules once, left to right.
 *
 * Single pass by construction: the replacement text is never rescanned, so a
 * learned rule cannot feed another learned rule.
 */
export function applyLearnedLexicon(
  text: string,
  lexicon: LearnedLexicon,
): LearnedLexiconApplication {
  if (!text || lexicon.rules.length === 0) return { text, applied: [] };

  const bySpoken = new Map(lexicon.rules.map((rule) => [rule.spoken, rule]));
  const matchKey = (value: string) => phraseTokens(value).join(' ');
  const pattern = new RegExp(lexicon.rules.map(rulePattern).join('|'), 'giu');
  const applied: LearnedLexiconApplication['applied'] = [];
  const seen = new Set<string>();

  const learned = text.replace(pattern, (match) => {
    const rule = bySpoken.get(matchKey(match));
    if (!rule) return match;
    if (matchKey(match) === matchKey(rule.preferred)) return match;
    if (!seen.has(rule.spoken)) {
      seen.add(rule.spoken);
      applied.push({
        spoken: rule.spoken,
        preferred: rule.preferred,
        origin: rule.origin,
      });
    }
    return rule.preferred;
  });

  return { text: learned, applied };
}

/**
 * Keep the non-lexical parts of a personal model (contextual transcript
 * repairs, phrase maps) while removing lexical rules already applied by
 * `applyLearnedLexicon`. Prevents a second, different substitution pass.
 */
export function withoutLexicalRules(
  model?: PersonalLanguageModel | null,
): PersonalLanguageModel | undefined {
  if (!model) return undefined;
  return { ...model, vocabulary: [], nameAliases: [] };
}

/** One reviewable line per rule, stable for the same evidence. */
export function describeLearnedLexicon(lexicon: LearnedLexicon): string[] {
  return lexicon.rules.map(
    (rule) =>
      `${rule.spoken} → ${rule.preferred} [${rule.kind}, ${rule.origin}, evidence ${rule.evidence}]`,
  );
}
