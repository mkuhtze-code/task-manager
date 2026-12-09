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
    const previousObject =
      [...resolved].reverse().find((prior) => prior.objectText)?.objectText ??
      previousAct?.rawSpan ??
      null;
    for (const m of act.rawSpan.matchAll(PRONOUN_RE)) {
      const pronoun = m[1];
      const idx = m.index ?? 0;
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
      // "that fact", "that errand", "this sentence" point at the clause just
      // before them. The utterance supplies the referent, so do not ask.
      // "Save this sentence as a note" points at the utterance itself.
      if (
        /^(this|that)$/i.test(pronoun) &&
        /^\s+(?:sentence|message|note|text|quote|instruction)\b/i.test(after)
      ) {
        refs.push({
          pronoun,
          resolvedTo: 'this utterance',
          candidateIds: [],
          confidence: 'medium',
          requiresClarification: false,
        });
        continue;
      }
      if (
        previousObject &&
        /^(this|that)$/i.test(pronoun) &&
        /^\s+(?!(?:we|i|you|they|he|she|it|there|is|was|would|could|should|can|will|do|does|did)\b)[a-z]/i.test(
          after
        )
      ) {
        refs.push({
          pronoun,
          resolvedTo: previousObject,
          candidateIds: [previousObject],
          confidence: 'medium',
          requiresClarification: false,
        });
        continue;
      }
      // "this Friday / this afternoon / this week" is temporal, not anaphora
      if (
        /^(this|that)$/i.test(pronoun) &&
        /^\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|week|weekend|month|year|time)\b/i.test(
          after
        )
      ) {
        continue;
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
