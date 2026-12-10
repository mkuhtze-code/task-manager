/**
 * Deterministic reference resolution.
 * Combines utterance-local priors with optional Dokkit SpeechUnderstandingContext.
 */

import type { Confidence } from '../types';
import type { ReferenceResolution, SemanticAct } from './types';
import {
  type SpeechUnderstandingContext,
  linkEntitiesInText,
  resolveFocusReference,
} from './context';

const PRONOUN_RE = /\b(him|her|them|it|that|this)\b/gi;

// Demonstratives that point at the utterance itself, at the preceding clause,
// or at the preceding object. The noun decides which one; a bare guess is not
// allowed.
const SELF_REFERENCE_NOUN_RE = /^\s+(?:sentence|instruction|quote)\b/i;
const PROPOSITION_NOUN_RE =
  /^\s+(?:fact|point|issue|problem|detail|claim|statement|question|story)\b/i;
const GENERIC_ENTITY_NOUN_RE =
  /^\s+(?:thing|item|task|job|one|message|note|text|document|file|email)\b/i;
// An errand, booking or appointment is an event, not an object. The event is
// the preceding clause, so that clause is its antecedent.
const EVENT_NOUN_RE =
  /^\s+(?:errand|appointment|booking|trip|journey|pickup|pick-up|delivery|visit|chore)\b/i;
// "that we'd do it" uses "that" as a conjunction. There is no referent, so
// the pronoun is ignored.
const COMPLEMENTIZER_RE =
  /^(?:we|i|you|they|he|she|it|there|is|was|were|would|could|should|can|will|do|does|did|has|have|had|means|meant|happened)$/;
// Words that follow "that" but do not name an object. A demonstrative before
// one of these is not a noun phrase, so the normal resolver still runs.
const FUNCTION_WORD_RE =
  /^(?:we|i|you|they|he|she|it|there|is|was|were|would|could|should|can|will|do|does|did|has|have|had|means|meant|happened|to|for|with|from|in|on|at|by|about|into|over|under|after|before|up|down|out|off|back|again|first|now|later|today|tomorrow|tonight|this|that)$/;
const TEMPORAL_NOUN_RE =
  /^\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|week|weekend|month|year|time|day)\b/i;

/** True when the match sits inside a quoted span. A pronoun in a quote is the
 * quoted speaker's referent, not the user's. */
function isInsideQuotedSpan(text: string, index: number): boolean {
  const before = text.slice(0, index);
  if ((before.match(/["“”]/g) ?? []).length % 2 === 1) return true;
  // Count a single quote as an opening quote only when it starts a word, and
  // as a closing quote only when it ends one. Apostrophes in "don't" do not
  // count either way.
  const opens = before.match(/(?:^|[\s(])['‘]/g)?.length ?? 0;
  const closes = before.match(/['’](?=$|[\s.,;!?])/g)?.length ?? 0;
  return opens > closes;
}

export type PriorEntity = {
  label: string;
  kind: 'person' | 'job' | 'task' | 'meeting' | 'quote' | 'thing' | 'unknown';
  actId?: string;
  entityId?: string;
};

export function entitiesFromActs(acts: SemanticAct[]): PriorEntity[] {
  const out: PriorEntity[] = [];
  for (const a of acts) {
    if (a.sourceSpeaker) out.push({ label: a.sourceSpeaker, kind: 'person', actId: a.id });
    for (const link of a.entityLinks ?? []) {
      out.push({
        label: link.label,
        kind: link.kind === 'place' ? 'thing' : link.kind,
        actId: a.id,
        entityId: link.entityId,
      });
    }
    if (a.objectText) {
      const obj = a.objectText.trim();
      const person = obj.match(/^([A-Z][a-z]+)(?:\s|$)/);
      if (person && a.actionVerb && /ask|call|email|meet|message|text|send|remind/.test(a.actionVerb)) {
        out.push({ label: person[1], kind: 'person', actId: a.id });
      }
      if (/\bjob\b/i.test(obj)) out.push({ label: obj.slice(0, 60), kind: 'job', actId: a.id });
      if (/\bquote\b/i.test(obj)) out.push({ label: obj.slice(0, 60), kind: 'quote', actId: a.id });
      if (/\bmeeting\b/i.test(obj)) out.push({ label: obj.slice(0, 60), kind: 'meeting', actId: a.id });
      if (/\btask\b/i.test(obj)) out.push({ label: obj.slice(0, 60), kind: 'task', actId: a.id });
    }
  }
  return out;
}

function resolveOne(
  pronoun: string,
  priors: PriorEntity[],
  clause: string,
  ctx?: SpeechUnderstandingContext | null,
  previousObject?: string | null
): ReferenceResolution {
  const p = pronoun.toLowerCase();

  if (['it', 'that', 'this'].includes(p)) {
    const focus = resolveFocusReference(p, ctx);
    if (focus && focus.confidence !== 'low') {
      return {
        pronoun: p,
        resolvedTo: focus.label,
        candidateIds: [focus.entityId],
        confidence: focus.confidence,
        requiresClarification: false,
      };
    }
  }

  const people = priors.filter((e) => e.kind === 'person');
  const jobs = priors.filter((e) => e.kind === 'job' || e.kind === 'task');
  const quotes = priors.filter((e) => e.kind === 'quote');
  const meetings = priors.filter((e) => e.kind === 'meeting');

  if (/\bthe\s+job\b/i.test(clause) && jobs.length === 1) {
    return {
      pronoun: p,
      resolvedTo: jobs[0].label,
      candidateIds: jobs[0].entityId ? [jobs[0].entityId] : [jobs[0].label],
      confidence: 'high',
      requiresClarification: false,
    };
  }
  if (/\bthe\s+job\b/i.test(clause) && ctx?.jobs?.length === 1) {
    return {
      pronoun: p,
      resolvedTo: ctx.jobs[0].label,
      candidateIds: [ctx.jobs[0].id],
      confidence: 'high',
      requiresClarification: false,
    };
  }
  if (/\bthe\s+meeting\b/i.test(clause) && meetings.length === 1) {
    return {
      pronoun: p,
      resolvedTo: meetings[0].label,
      candidateIds: [meetings[0].label],
      confidence: 'high',
      requiresClarification: false,
    };
  }

  if (p === 'him' || p === 'her' || p === 'them') {
    if (people.length === 1) {
      return {
        pronoun: p,
        resolvedTo: people[0].label,
        candidateIds: people[0].entityId ? [people[0].entityId] : [people[0].label],
        confidence: 'high',
        requiresClarification: false,
      };
    }
    if (ctx?.people?.length === 1 && people.length === 0) {
      return {
        pronoun: p,
        resolvedTo: ctx.people[0].label,
        candidateIds: [ctx.people[0].id],
        confidence: 'medium',
        requiresClarification: false,
      };
    }
    if (people.length > 1) {
      return {
        pronoun: p,
        resolvedTo: null,
        candidateIds: people.map((x) => x.entityId ?? x.label),
        confidence: 'low',
        requiresClarification: true,
      };
    }
    return { pronoun: p, resolvedTo: null, candidateIds: [], confidence: 'low', requiresClarification: true };
  }

  if (p === 'it' || p === 'that' || p === 'this') {
    const objects = [...jobs, ...quotes, ...meetings];
    if (objects.length === 1) {
      return {
        pronoun: p,
        resolvedTo: objects[0].label,
        candidateIds: objects[0].entityId ? [objects[0].entityId] : [objects[0].label],
        confidence: 'medium',
        requiresClarification: false,
      };
    }
    if (objects.length > 1) {
      const last = objects[objects.length - 1];
      return {
        pronoun: p,
        resolvedTo: last.label,
        candidateIds: objects.map((o) => o.entityId ?? o.label),
        confidence: 'low',
        requiresClarification: true,
      };
    }
    // "Call it 'Q3 review'" after "Change the title" refers to the object of
    // the act just before it in the same utterance.
    if (previousObject) {
      return {
        pronoun: p,
        resolvedTo: previousObject,
        candidateIds: [previousObject],
        confidence: 'medium',
        requiresClarification: false,
      };
    }
    return { pronoun: p, resolvedTo: null, candidateIds: [], confidence: 'low', requiresClarification: true };
  }

  return { pronoun: p, resolvedTo: null, candidateIds: [], confidence: 'low', requiresClarification: true };
}

/** The object an imperative already named: "place the legend …". */
function leadingObjectNounPhrase(act: SemanticAct): string | null {
  const object = act.objectText?.trim();
  if (!object) return null;
  const match = object.match(
    /^(?:the|a|an|this|that|these|those|my|your|our|their|his|her|its)\s+[\p{L}][\p{L}'’-]*/iu
  );
  return match?.[0] ?? null;
}

/** The noun phrase a condition introduces: "if the audit fails, flag it". */
function conditionAntecedent(act: SemanticAct): string | null {
  const raw = act.condition?.raw;
  if (!raw) return null;
  const match = raw.match(
    /\b(?:the|a|an|this|that|these|those|my|your|our|their|his|her|its)\s+[\p{L}][\p{L}'’-]*/iu
  );
  return match?.[0] ?? null;
}

function peopleNamedInCurrentAct(act: SemanticAct): PriorEntity[] {
  const object = act.objectText?.trim() ?? '';
  const named = new Set<string>();
  const actionMatch = object.match(/^(?:ask|call|email|text|message|meet|send|remind|speak\s+to|talk\s+to)\s+([A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+)?)(?=\s|$)/);
  const leadingName = object.match(/^([A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+)?)(?=\s|$)/);
  if (actionMatch?.[1]) named.add(actionMatch[1]);
  else if (leadingName?.[1] && act.actionVerb && /ask|call|email|meet|message|text|send|remind/.test(act.actionVerb)) named.add(leadingName[1]);
  const secondPerson = object.match(/\band\s+([A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+)?)(?=\s|$)/);
  if (secondPerson?.[1]) named.add(secondPerson[1]);
  if (named.size !== 1) return [];
  return [{ label: [...named][0], kind: 'person', actId: act.id }];
}

/**
 * Resolve conversational pronouns against the nearest preceding act that
 * actually names a person. A whole-utterance bag of names is not a discourse
 * model: "Call John. Email Sarah. Ask him..." normally means Sarah.
 *
 * Multiple people introduced together remain ambiguous; recency must never
 * turn a genuinely plural antecedent into a guessed singular one.
 */
function nearestPriorPeople(acts: SemanticAct[]): PriorEntity[] {
  for (let i = acts.length - 1; i >= 0; i--) {
    const act = acts[i];
    const fromAct = [
      ...peopleNamedInCurrentAct(act),
      ...(act.entityLinks ?? [])
        .filter((link) => link.kind === 'person')
        .map((link) => ({
          label: link.label,
          kind: 'person' as const,
          actId: act.id,
          entityId: link.entityId,
        })),
    ];
    const unique = fromAct.filter(
      (person, index, all) =>
        all.findIndex((candidate) => candidate.label.toLowerCase() === person.label.toLowerCase()) === index
    );
    if (unique.length > 0) return unique;
  }
  return [];
}

export function resolveReferencesInActs(
  acts: SemanticAct[],
  ctx?: SpeechUnderstandingContext | null
): SemanticAct[] {
  const resolved: SemanticAct[] = [];
  for (let i = 0; i < acts.length; i++) {
    const act = acts[i];
    const priors = entitiesFromActs(resolved);
    const localPeople = peopleNamedInCurrentAct(act).filter(
      (person) => !priors.some((prior) => prior.kind === 'person' && prior.label.toLowerCase() === person.label.toLowerCase())
    );
    const nearestPeople = localPeople.length ? localPeople : nearestPriorPeople(resolved);
    // Preserve non-person context for "it/that", but scope personal pronouns
    // to the nearest local antecedent instead of every person ever mentioned.
    const referencePriors = [
      ...priors.filter((prior) => prior.kind !== 'person'),
      ...(nearestPeople.length ? nearestPeople : priors.filter((prior) => prior.kind === 'person')),
    ];
    const refs: ReferenceResolution[] = [];
    const previousAct = resolved[resolved.length - 1];
    // Only a real object is an antecedent. Using the previous clause text
    // turned "that invoice" into "move the parcel", which is a wrong guess.
    const previousObject =
      [...resolved].reverse().find((prior) => prior.objectText)?.objectText ?? null;
    const previousClause = previousAct?.rawSpan ?? null;
    for (const m of act.rawSpan.matchAll(PRONOUN_RE)) {
      const pronoun = m[1];
      const idx = m.index ?? 0;
      if (isInsideQuotedSpan(act.rawSpan, idx)) continue;
      const after = act.rawSpan.slice(idx + pronoun.length);
      // "I told them I'd check" names the listener, not the task object.
      // "Ask him to send it" still needs him resolved.
      const listener = act.rawSpan
        .match(/\b(?:told|asked|tell|ask|tells|asks)\s+(him|her|them)\b/i)?.[1]
        ?.toLowerCase();
      if (
        listener &&
        pronoun.toLowerCase() === listener &&
        /^\s+(?:that\s+)?(?:i|we)(?:'d|’d|\s+would|\s+will|'ll|’ll)\b/i.test(after)
      ) {
        continue;
      }
      // A pronoun inside a time or alternative adjunct ("not before it",
      // "before adding it", "rather than paying it") does not name a missing
      // task object. The act already has its own object, so the adjunct must
      // not force a clarification.
      const prefix = act.rawSpan.slice(0, idx);
      if (/\b(?:before|after|until|since|rather\s+than|instead\s+of)\s+(?:[\p{L}'’-]+\s+){0,2}$/iu.test(prefix)) {
        continue;
      }
      // "this Friday / this afternoon / this week" is temporal, not anaphora.
      // Check it before the object shortcut, or the date resolves to an object.
      if (/^(this|that)$/i.test(pronoun) && TEMPORAL_NOUN_RE.test(after)) {
        continue;
      }
      // "that fact" points at the preceding clause (a proposition), not an
      // object. "This sentence" points at the utterance.
      if (/^(this|that)$/i.test(pronoun) && PROPOSITION_NOUN_RE.test(after)) {
        refs.push({
          pronoun,
          resolvedTo: previousClause ?? 'this utterance',
          candidateIds: [],
          confidence: 'medium',
          requiresClarification: false,
        });
        continue;
      }
      if (/^(this|that)$/i.test(pronoun) && SELF_REFERENCE_NOUN_RE.test(after)) {
        refs.push({
          pronoun,
          resolvedTo: 'this utterance',
          candidateIds: [],
          confidence: 'medium',
          requiresClarification: false,
        });
        continue;
      }
      // An event noun ("that errand") points at the preceding clause. With no
      // clause, ask instead of guessing.
      if (/^(this|that)$/i.test(pronoun) && EVENT_NOUN_RE.test(after)) {
        refs.push({
          pronoun,
          resolvedTo: previousClause ?? 'this utterance',
          candidateIds: [],
          confidence: 'medium',
          requiresClarification: false,
        });
        continue;
      }
      // A generic entity noun ("that thing") points at the previous object.
      // With no object, ask instead of guessing.
      if (/^(this|that)$/i.test(pronoun) && GENERIC_ENTITY_NOUN_RE.test(after)) {
        refs.push(
          previousObject
            ? {
                pronoun,
                resolvedTo: previousObject,
                candidateIds: [previousObject],
                confidence: 'medium',
                requiresClarification: false,
              }
            : { pronoun, resolvedTo: null, candidateIds: [], confidence: 'low', requiresClarification: true }
        );
        continue;
      }
      // Letters only, so "we'd" reads as the complementizer "we".
      const afterNoun = after.match(/^\s+([\p{L}]+)/u)?.[1]?.toLowerCase();
      // "not that we'd do it" uses "that" as a conjunction, not a referent.
      if (/^(this|that)$/i.test(pronoun) && afterNoun && COMPLEMENTIZER_RE.test(afterNoun)) {
        continue;
      }
      // A bare "it" at the end of a clause points at the preceding clause
      // when that clause is the only local evidence ("I'd check, not that
      // we'd do it"). A pronoun with a following noun is handled below.
      if (pronoun.toLowerCase() === 'it' && !afterNoun) {
        refs.push(
          previousObject || previousClause
            ? {
                pronoun,
                resolvedTo: previousObject ?? previousClause,
                candidateIds: previousObject ? [previousObject] : [],
                confidence: 'medium',
                requiresClarification: false,
              }
            : { pronoun, resolvedTo: null, candidateIds: [], confidence: 'low', requiresClarification: true }
        );
        continue;
      }
      // "that invoice" resolves only when the antecedent names the same thing.
      // Otherwise the noun is a real missing referent and must be clarified.
      if (
        /^(this|that)$/i.test(pronoun) &&
        afterNoun &&
        !FUNCTION_WORD_RE.test(afterNoun)
      ) {
        const matchesPrevious = previousObject
          ? previousObject.toLowerCase().includes(afterNoun)
          : false;
        refs.push(
          matchesPrevious
            ? {
                pronoun,
                resolvedTo: previousObject,
                candidateIds: [previousObject as string],
                confidence: 'medium',
                requiresClarification: false,
              }
            : { pronoun, resolvedTo: null, candidateIds: [], confidence: 'low', requiresClarification: true }
        );
        continue;
      }
      // Same-act binding: a later "it" or "them" refers to the object the
      // imperative already named ("place the legend … keep it outside").
      if (/^(it|them)$/i.test(pronoun)) {
        const ownObject = leadingObjectNounPhrase(act);
        if (ownObject) {
          const at = act.rawSpan.toLocaleLowerCase().indexOf(ownObject.toLocaleLowerCase());
          if (at >= 0 && at < idx) {
            refs.push({
              pronoun,
              resolvedTo: ownObject,
              candidateIds: [ownObject],
              confidence: 'medium',
              requiresClarification: false,
            });
            continue;
          }
        }
        // A conditional names the thing the following act acts on:
        // "if the audit fails, flag it for review".
        const antecedent = conditionAntecedent(act);
        if (antecedent) {
          refs.push({
            pronoun,
            resolvedTo: antecedent,
            candidateIds: [antecedent],
            confidence: 'medium',
            requiresClarification: false,
          });
          continue;
        }
      }
      refs.push(resolveOne(pronoun, referencePriors, act.rawSpan, ctx, previousObject));
    }
    // Only treat "the job/quote/…" as anaphora when the act is not already a clear
    // create with a person object (topic phrases like "about the quote" are not refs).
    // A definite noun object ("check the quote", "send the report",
    // "attend the meeting") is actionable context, not an unresolved
    // anaphoric reference. Require an explicit mutation verb before treating
    // these noun phrases as a reference that needs an antecedent.
    const updateLang = /\b(?:move|update|push|postpone|attach|put|delete|cancel|reschedule)\b/i.test(act.rawSpan);
    if (updateLang && /\bthe\s+(job|quote|meeting|task)\b/i.test(act.rawSpan)) {
      const noun = act.rawSpan.match(/\bthe\s+(job|quote|meeting|task)\b/i)?.[1] ?? 'job';
      refs.push(
        resolveOne(noun === 'job' || noun === 'task' ? 'it' : 'that', priors, act.rawSpan, ctx)
      );
    }

    const links = linkEntitiesInText(act.rawSpan, ctx);
    for (const r of refs) {
      if (r.resolvedTo && r.confidence !== 'low' && r.candidateIds.length === 1) {
        const id = r.candidateIds[0];
        if (!links.some((l) => l.entityId === id)) {
          const fromCtx = [
            ...(ctx?.people ?? []),
            ...(ctx?.jobs ?? []),
            ...(ctx?.tasks ?? []),
            ...(ctx?.meetings ?? []),
          ].find((e) => e.id === id || e.label === r.resolvedTo);
          if (fromCtx) {
            links.push({
              entityId: fromCtx.id,
              label: fromCtx.label,
              kind: fromCtx.kind,
              matchedSpan: r.pronoun,
              confidence: r.confidence,
              source: 'pronoun',
            });
          }
        }
      }
    }

    const needsClarify =
      refs.some((r) => r.requiresClarification) ||
      links.filter((l) => l.kind === 'person' && l.confidence === 'high').length > 1;

    const targetsExisting =
      links.some((l) => l.kind === 'job' || l.kind === 'task' || l.kind === 'meeting') &&
      /\b(?:move|update|push|postpone|add|attach|put)\b/i.test(act.rawSpan);

    resolved.push({
      ...act,
      references: refs.length ? refs : act.references,
      entityLinks: links.length ? links : act.entityLinks,
      targetsExistingContext: targetsExisting || act.targetsExistingContext,
      requiresClarification: act.requiresClarification || needsClarify,
      evidence: [
        ...act.evidence,
        ...links.map((l) => ({
          signal: `entity_link:${l.kind}`,
          source: 'context',
          span: `${l.matchedSpan}→${l.label}`,
        })),
        ...(needsClarify ? [{ signal: 'ambiguous_reference', source: 'references' }] : []),
      ],
    });
  }
  return resolved;
}

export type { Confidence, SpeechUnderstandingContext };
