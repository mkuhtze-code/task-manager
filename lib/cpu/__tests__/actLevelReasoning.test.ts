import { describe, expect, it } from 'vitest';
import { processCpuInteraction } from '@/lib/cpu';
import type { SemanticEnvelope, SemanticEnvelopeAct } from '@/lib/semantic-contract/envelope';

const base = {
  userId: 'act-reasoning-test',
  context: {
    interface: 'capture',
    surface: 'today',
    todayDate: '2026-10-07',
    remainingMinsToday: 120,
    openTaskCount: 2,
    jobs: [{ id: 'job-riverside', name: 'Riverside Apartments', locationText: '10 River Road' }],
    meetings: [{ id: 'meeting-warranty', text: 'Warranty inspection', startAt: '2026-10-08T14:00:00' }],
  },
  dryRun: true,
};

function makeAct(overrides: Partial<SemanticEnvelopeAct> & Pick<SemanticEnvelopeAct, 'id' | 'rawSpan'>): SemanticEnvelopeAct {
  return {
    id: overrides.id,
    kind: 'action',
    rawSpan: overrides.rawSpan,
    polarity: 'positive',
    actionVerb: null,
    objectText: null,
    subjectText: null,
    sourceSpeaker: null,
    temporalRaw: null,
    temporalRelation: null,
    temporalResolvedDate: null,
    certainty: null,
    commitment: null,
    condition: null,
    dependency: null,
    references: [],
    entityLinks: [],
    corrections: [],
    evidence: [{ signal: 'explicit_action', source: 'fixture' }],
    confidence: 'high',
    blocksTaskCreation: false,
    requiresClarification: false,
    targetsExistingContext: false,
    provenance: { system: 'speech-pipeline', sourceActId: overrides.id },
    ...overrides,
  };
}

function makeEnvelope(text: string, acts: SemanticEnvelopeAct[]): SemanticEnvelope {
  return {
    contract: 'dokkit.semantic-envelope',
    version: 1,
    source: { kind: 'typed', system: 'speech-pipeline', rawText: text, normalizedText: text },
    acts,
    correctionChain: [],
    entities: [],
    temporalExpressions: [],
    relations: [],
    constraints: [],
    context: {
      speechAct: 'REQUEST', intent: 'create', certainty: 'definite', commitment: 'strong',
      urgency: null, dateHint: null, timeHint: null, relatedJobText: null, relatedMeetingText: null,
      isRefinement: false, isCorrection: false, mustNotCreateTask: false, requiresConfirmation: true,
      confidence: 'high', evidence: [],
    },
    provenance: { semanticProducer: 'speech-pipeline', adapterVersion: 1, lossyProjection: false, lossNotes: [] },
  };
}

describe('Dokkit CPU — act-level situational reasoning', () => {
  it('matches each act independently and does not leak one act’s job association into another', () => {
    const text = 'Visit Riverside Apartments tomorrow morning. Call Jordan at 2pm about the warranty. Email Sarah the quote.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({
        id: 'act-visit', rawSpan: 'Visit Riverside Apartments tomorrow morning',
        actionVerb: 'visit', objectText: 'Riverside Apartments', temporalRaw: 'tomorrow morning',
        temporalResolvedDate: '2026-10-08',
        entityLinks: [{ entityId: 'job-riverside', label: 'Riverside Apartments', kind: 'job', confidence: 'high' }],
      }),
      makeAct({
        id: 'act-call', rawSpan: 'Call Jordan at 2pm about the warranty',
        actionVerb: 'call', objectText: 'Jordan about the warranty', temporalRaw: '2pm',
        temporalRelation: 'on',
        entityLinks: [{ entityId: 'meeting-warranty', label: 'Warranty inspection', kind: 'meeting', confidence: 'high' }],
      }),
      makeAct({
        id: 'act-email', rawSpan: 'Email Sarah the quote',
        actionVerb: 'email', objectText: 'Sarah the quote',
      }),
    ]);

    const result = processCpuInteraction({
      ...base,
      input: { type: 'text', text },
      semanticEnvelope,
    });

    expect(result.decision.actReasoning).toHaveLength(3);
    expect(result.decision.actReasoning[0].matches).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'job', targetId: 'job-riverside', confidence: 'high' }),
    ]));
    expect(result.decision.actReasoning[0].matches.some(match => match.kind === 'temporal')).toBe(false);
    expect(result.decision.actReasoning[0].constraints).toContain('meeting_time_conflict:meeting-warranty');
    expect(result.decision.actReasoning[1].matches).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'meeting', targetId: 'meeting-warranty' }),
    ]));
    expect(result.decision.actReasoning[2].matches).toHaveLength(0);

    const jobOpportunities = result.decision.rankedOpportunities.filter(item => item.kind === 'job');
    expect(jobOpportunities.every(item => item.actId === 'act-visit')).toBe(true);
    expect(result.decision.authority).toEqual(result.decision.interaction.authority);
    expect(result.decision.recommendedAction).toBe(result.decision.interaction.action);
  });

  it('keeps evidence confidence separate from opportunity priority', () => {
    const text = 'Email Riverside Apartments the quote by Friday.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({
        id: 'act-email', rawSpan: text, actionVerb: 'email', objectText: 'Riverside Apartments the quote',
        temporalRaw: 'by Friday', temporalRelation: 'by', confidence: 'high',
        entityLinks: [{ entityId: 'job-riverside', label: 'Riverside Apartments', kind: 'job', confidence: 'high' }],
      }),
    ]);
    const result = processCpuInteraction({ ...base, input: { type: 'text', text }, semanticEnvelope });
    const frame = result.decision.actReasoning[0];

    expect(frame.confidenceScore).toBeGreaterThanOrEqual(0.85);
    expect(frame.matches[0]?.confidenceScore).toBeGreaterThanOrEqual(0.95);
    expect(frame.matches[0]?.priorityScore).toBeGreaterThan(frame.matches[0]?.confidenceScore ?? 0);
    expect(result.decision.rankedOpportunities[0]?.confidenceScore).toBeGreaterThanOrEqual(0.95);
    expect(result.decision.rankedOpportunities[0]?.score).toBeGreaterThan(50);
  });

  it('does not join a bare clock time to a meeting on an unknown date', () => {
    const text = 'Call Jordan at 2pm.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({ id: 'act-call', rawSpan: text, actionVerb: 'call', objectText: 'Jordan', temporalRaw: '2pm' }),
    ]);
    const result = processCpuInteraction({ ...base, input: { type: 'text', text }, semanticEnvelope });

    expect(result.decision.actReasoning[0].matches.some(match => match.kind === 'temporal')).toBe(false);
  });

  it('requires both resolved date and exact clock time for a temporal meeting match', () => {
    const text = 'Call Jordan at 2pm tomorrow about the warranty.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({
        id: 'act-call', rawSpan: text, actionVerb: 'call', objectText: 'Jordan about the warranty',
        temporalRaw: '2pm tomorrow', temporalResolvedDate: '2026-10-08',
      }),
    ]);
    const result = processCpuInteraction({ ...base, input: { type: 'text', text }, semanticEnvelope });

    expect(result.decision.actReasoning[0].matches).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'temporal', targetId: 'meeting-warranty', confidence: 'high' }),
    ]));
  });

  it('records a same-day meeting time conflict instead of claiming a temporal match', () => {
    const text = 'Call Jordan at 3pm tomorrow.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({
        id: 'act-call', rawSpan: text, actionVerb: 'call', objectText: 'Jordan',
        temporalRaw: '3pm tomorrow', temporalResolvedDate: '2026-10-08',
      }),
    ]);
    const result = processCpuInteraction({
      ...base,
      input: { type: 'text', text },
      semanticEnvelope,
      context: {
        ...base.context,
        meetings: [{ id: 'meeting-warranty', text: 'Warranty inspection', startAt: '2026-10-08T14:00:00' }],
      },
    });

    const frame = result.decision.actReasoning[0];
    expect(frame.constraints).toContain('meeting_time_conflict:meeting-warranty');
    expect(frame.matches.some(match => match.kind === 'temporal')).toBe(false);
  });

  it('retains conditional and dependency constraints without inventing an entity match', () => {
    const text = 'Confirm access, then start the repair once that is done.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({ id: 'act-confirm', rawSpan: 'Confirm access', actionVerb: 'confirm', objectText: 'access' }),
      makeAct({
        id: 'act-repair', rawSpan: 'start the repair once that is done',
        actionVerb: 'start', objectText: 'the repair',
        dependency: { raw: 'once that is done', kind: 'once', confidence: 'high' },
      }),
    ]);
    const result = processCpuInteraction({ ...base, input: { type: 'text', text }, semanticEnvelope });
    const repair = result.decision.actReasoning.find(frame => frame.actId === 'act-repair');

    expect(repair?.constraints).toContain('dependency:once:once that is done');
    expect(repair?.matches).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'dependency', targetId: 'act-confirm', relation: 'depends_on' }),
    ]));
  });

  it('does not create positive matching opportunities for negated or retracted acts', () => {
    const text = 'Do not call the Riverside site manager.';
    const semanticEnvelope = makeEnvelope(text, [
      makeAct({
        id: 'act-negated', rawSpan: text, kind: 'action', polarity: 'negated',
        actionVerb: 'call', objectText: 'Riverside site manager',
      }),
    ]);
    const result = processCpuInteraction({ ...base, input: { type: 'text', text }, semanticEnvelope });

    expect(result.decision.actReasoning[0].constraints).toContain('negated_act');
    expect(result.decision.actReasoning[0].matches).toHaveLength(0);
  });

  it('does not reason from a stale envelope belonging to a different utterance', () => {
    const semanticEnvelope = makeEnvelope('Email Sarah the quote.', [
      makeAct({ id: 'stale-act', rawSpan: 'Email Sarah the quote', actionVerb: 'email' }),
    ]);
    const result = processCpuInteraction({
      ...base,
      input: { type: 'text', text: 'Call Jordan about the warranty.' },
      semanticEnvelope,
    });

    expect(result.decision.actReasoning).toHaveLength(0);
    expect(result.decision.opportunities.some(item => item.actId === 'stale-act')).toBe(false);
  });
});
