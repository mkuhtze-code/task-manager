import { describe, expect, it } from 'vitest';
import { processCpuInteraction } from '@/lib/cpu';
import { emptyWorkingMemory, makeMemoryItem, remember } from '@/lib/engine/workingMemory';

const base = {
  userId: 'phase8-test',
  context: {
    interface: 'capture',
    surface: 'today',
    todayDate: '2026-10-07',
    remainingMinsToday: 120,
    openTaskCount: 2,
    jobs: [],
    meetings: [],
  },
  dryRun: true,
};

describe('Dokkit CPU Phase 8 — cross-world reasoning', () => {
  it('connects a task to a job through location without changing the action', () => {
    const result = processCpuInteraction({
      ...base,
      input: {
        type: 'text',
        text: 'I need to drop off clips to 64 Grace James Road today',
      },
      context: {
        ...base.context,
        jobs: [
          {
            id: 'job-grace',
            name: 'Grace James',
            locationText: '64 Grace James Road, Pukekohe',
          },
        ],
      },
    });

    const opportunity = result.decision.opportunities.find(
      (item) => item.reason === 'job_location_convergence',
    );

    expect(opportunity?.kind).toBe('job');
    expect(opportunity?.entityIds).toContain('job-grace');
    expect(result.decision.action?.kind).toBe('create_task');
  });

  it('connects an explicitly referenced meeting', () => {
    const result = processCpuInteraction({
      ...base,
      input: {
        type: 'text',
        text: 'Ask the Smith site meeting about the flashing',
      },
      context: {
        ...base.context,
        meetings: [
          {
            id: 'meeting-smith',
            text: 'Smith site meeting',
            startAt: '2026-10-07T15:00:00',
          },
        ],
      },
    });

    const opportunity = result.decision.opportunities.find(
      (item) => item.reason === 'meeting_reference_match',
    );

    expect(opportunity?.kind).toBe('meeting');
    expect(opportunity?.entityIds).toContain('meeting-smith');
  });

  it('detects temporal convergence with a meeting when date and time are explicit', () => {
    const result = processCpuInteraction({
      ...base,
      input: {
        type: 'text',
        text: 'I need to call the supplier at 3pm today',
      },
      context: {
        ...base.context,
        meetings: [
          {
            id: 'meeting-supplier',
            text: 'Supplier meeting',
            startAt: '2026-10-07T15:00:00',
          },
        ],
      },
    });

    const opportunity = result.decision.opportunities.find(
      (item) => item.reason === 'meeting_time_convergence',
    );

    expect(opportunity?.kind).toBe('temporal');
    expect(opportunity?.entityIds).toContain('meeting-supplier');
  });

  it('matches minute-precision clock times and rejects a different meeting time', () => {
    const matching = processCpuInteraction({
      ...base,
      input: { type: 'text', text: 'I need to call the supplier at 3:30pm' },
      context: {
        ...base.context,
        meetings: [{ id: 'meeting-330', text: 'Supplier meeting', startAt: '2026-10-07T15:30:00' }],
      },
    });
    expect(matching.decision.opportunities.some(
      (item) => item.reason === 'meeting_time_convergence' && item.entityIds.includes('meeting-330'),
    )).toBe(true);

    const different = processCpuInteraction({
      ...base,
      input: { type: 'text', text: 'I need to call the supplier at 4pm' },
      context: {
        ...base.context,
        meetings: [{ id: 'meeting-330', text: 'Supplier meeting', startAt: '2026-10-07T15:30:00' }],
      },
    });
    expect(different.decision.opportunities.some(
      (item) => item.reason === 'meeting_time_convergence',
    )).toBe(false);
  });

  it('hands the full semantic envelope to the CPU semantic brain without granting authority', () => {
    const semanticEnvelope = {
      contract: 'dokkit.semantic-envelope' as const,
      version: 1 as const,
      source: {
        kind: 'typed' as const,
        system: 'speech-pipeline' as const,
        rawText: 'Email Alex and call Sam.',
        normalizedText: 'Email Alex and call Sam.',
      },
      acts: [{
        id: 'act-email-alex',
        kind: 'action' as const,
        rawSpan: 'Email Alex',
        polarity: 'positive' as const,
        actionVerb: 'email',
        objectText: 'Alex',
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
        entityLinks: [{ entityId: 'job-alex', label: 'Alex', kind: 'job', confidence: 'high' as const }],
        corrections: [],
        evidence: [{ signal: 'explicit_action', source: 'fixture' }],
        confidence: 'high' as const,
        blocksTaskCreation: false,
        requiresClarification: false,
        targetsExistingContext: false,
        provenance: { system: 'speech-pipeline' as const, sourceActId: 'act-email-alex' },
      }],
      correctionChain: [],
      entities: [],
      temporalExpressions: [],
      relations: [],
      constraints: [],
      context: {
        speechAct: 'REQUEST', intent: 'create', certainty: 'definite', commitment: 'strong',
        urgency: null, dateHint: null, timeHint: null, relatedJobText: null, relatedMeetingText: null,
        isRefinement: false, isCorrection: false, mustNotCreateTask: false, requiresConfirmation: true,
        confidence: 'high' as const, evidence: [],
      },
      provenance: { semanticProducer: 'speech-pipeline' as const, adapterVersion: 1 as const, lossyProjection: false, lossNotes: [] },
    };

    const result = processCpuInteraction({
      ...base,
      semanticEnvelope,
      input: { type: 'text', text: 'Email Alex and call Sam.' },
      context: {
        ...base.context,
        jobs: [{ id: 'job-alex', name: 'Alex', locationText: null }],
      },
    });

    expect(result.contributions.find(item => item.brain === 'semantics')?.observations)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ value: 'semantic_act_count=1' }),
        expect.objectContaining({ value: expect.stringContaining('act=act-email-alex') }),
      ]));
    expect(result.contributions.find(item => item.brain === 'semantics')?.relationships)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ sourceId: 'act-email-alex', targetId: 'job-alex', relation: 'belongs_to' }),
      ]));
    expect(result.decision.authority).toEqual(result.decision.interaction.authority);
    expect(result.decision.action).toEqual(result.decision.interaction.action);

    const staleEnvelope = processCpuInteraction({
      ...base,
      semanticEnvelope,
      input: { type: 'text', text: 'hmm' },
    });
    expect(staleEnvelope.contributions.find(item => item.brain === 'semantics')?.observations)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'no_signal', value: 'no_shared_semantic_envelope' }),
      ]));
  });

  it('uses working memory as a bridge between worlds without inventing state', () => {
    let memory = emptyWorkingMemory('today');
    memory = remember(
      memory,
      makeMemoryItem({
        id: 'recent-job',
        type: 'job',
        label: 'Grace James',
        source: 'phase8-test',
        confidence: 'high',
        relationships: { location: '64 Grace James Road' },
      }),
    );

    const result = processCpuInteraction({
      ...base,
      input: {
        type: 'text',
        text: 'Drop off clips at 64 Grace James Road',
      },
      workingMemory: memory,
    });

    const opportunity = result.decision.opportunities.find(
      (item) => item.reason === 'working_memory_convergence',
    );

    expect(opportunity?.kind).toBe('memory');
    expect(opportunity?.entityIds).toContain('recent-job');
  });

  it('never lets cross-world opportunities veto a hard commitment', () => {
    const result = processCpuInteraction({
      ...base,
      context: {
        ...base.context,
        remainingMinsToday: 5,
        jobs: [
          {
            id: 'job-grace',
            name: 'Grace James',
            locationText: '64 Grace James Road',
          },
        ],
      },
      input: {
        type: 'text',
        text: 'I need to drop off clips to 64 Grace James Road in Pukekohe at 4pm today',
      },
    });

    expect(result.decision.authority.commitmentClass).toBe('HARD_COMMITMENT');
    expect(result.decision.authority.mayAct).toBe(true);
    expect(result.decision.outcome).toBe('ACT');
    expect(result.decision.action?.kind).toBe('create_task');
  });
});
