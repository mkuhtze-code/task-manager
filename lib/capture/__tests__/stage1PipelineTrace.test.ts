import { describe, expect, it } from 'vitest';
import { cleanCaptureTranscript } from '../cleanTranscript';
import { interpretCapture, type CaptureInterpretationTrace } from '../interpret';
import { captureProposalToReviewed, reviewedProposalsToCaptureInterpretation } from '../proposal';
import { resolveCaptureProposals } from '../resolve';
import { processCaptureSpeech } from '@/lib/speech/captureAdapter';

const TODAY = '2026-12-02';

const CASES = [
  {
    id: 'false-negative-cancel-target',
    expectedMode: 'task',
    input: 'Cancel the dentist appointment I made for Thursday',
    anchors: [{ value: 'cancel', category: 'action' }, { value: 'dentist', category: 'object' }, { value: 'Thursday', category: 'date' }],
  },
  {
    id: 'false-negative-research-composition',
    expectedMode: 'task',
    input: 'Compare the evidence for spaced repetition versus retrieval practice and save the strongest sources',
    anchors: [{ value: 'compare', category: 'action' }, { value: 'spaced repetition', category: 'object' }, { value: 'retrieval practice', category: 'object' }, { value: 'sources', category: 'object' }],
  },
  {
    id: 'false-negative-prepare-deliverable',
    expectedMode: 'task',
    input: 'Prepare a one-page summary of the Q3 numbers for tomorrow morning',
    anchors: [{ value: 'one-page summary', category: 'object' }, { value: 'Q3', category: 'context' }, { value: 'tomorrow morning', category: 'date' }],
  },
  {
    id: 'false-negative-time-correction',
    expectedMode: 'task',
    input: 'Move the review from 2 pm to 3:30, not 4',
    anchors: [{ value: 'review', category: 'object' }, { value: '3:30', category: 'time' }, { value: 'not 4', category: 'negation' }],
  },
  {
    id: 'false-negative-creative-action',
    expectedMode: 'task',
    input: 'Sketch three different cover concepts using a limited orange and blue palette',
    anchors: [{ value: 'sketch', category: 'action' }, { value: 'three', category: 'quantity' }, { value: 'cover concepts', category: 'object' }, { value: 'orange', category: 'qualifier' }, { value: 'blue', category: 'qualifier' }],
  },
  {
    id: 'false-negative-conditional-delete',
    expectedMode: 'task',
    input: 'Delete the old mockup after exporting the final artwork',
    anchors: [{ value: 'delete', category: 'action' }, { value: 'old mockup', category: 'object' }, { value: 'exporting', category: 'dependency' }, { value: 'final artwork', category: 'object' }],
  },
  {
    id: 'false-negative-person-and-condition',
    expectedMode: 'task',
    input: 'The client might want the downpipe moved, but check with the designer first',
    anchors: [{ value: 'client', category: 'person' }, { value: 'downpipe', category: 'object' }, { value: 'designer', category: 'person' }, { value: 'first', category: 'condition' }],
  },
  {
    id: 'false-negative-vocabulary-learning',
    expectedMode: 'special_action',
    input: 'I call the weekly review a “drift check”; add that phrase to my vocabulary',
    anchors: [{ value: 'weekly review', category: 'context' }, { value: 'drift check', category: 'term' }, { value: 'vocabulary', category: 'intent' }],
  },
  {
    id: 'clear-positive-control',
    expectedMode: 'task',
    input: 'Call the supplier tomorrow and email the revised quote to Morgan on Friday',
    anchors: [{ value: 'supplier', category: 'person' }, { value: 'tomorrow', category: 'date' }, { value: 'revised quote', category: 'object' }, { value: 'Morgan', category: 'person' }, { value: 'Friday', category: 'date' }],
  },
  {
    id: 'negative-control',
    expectedMode: 'non_task',
    input: 'I bought milk and bread already, so do not add them to the shopping list',
    anchors: [{ value: 'milk', category: 'object' }, { value: 'bread', category: 'object' }, { value: 'do not', category: 'negation' }],
  },
  {
    id: 'multi-act-job-scope',
    expectedMode: 'task',
    input: "I'm on the tools all day today at Mellons Bay job. Call Jordan today at 2pm about the warranty. After that email Sarah the quote. Tomorrow morning head to Riverside Apartments before the inspection.",
    anchors: [{ value: 'Mellons Bay', category: 'place' }, { value: 'Jordan', category: 'person' }, { value: '2pm', category: 'time' }, { value: 'Sarah', category: 'person' }, { value: 'quote', category: 'object' }, { value: 'Riverside Apartments', category: 'place' }, { value: 'tomorrow morning', category: 'date' }],
  },
] as const;

type TraceSource = 'text' | 'speech_transcript';
type TraceAnchorCategory = 'action' | 'person' | 'date' | 'time' | 'place' | 'negation' | 'condition' | 'dependency' | 'object' | 'context' | 'quantity' | 'qualifier' | 'term' | 'intent';
type TraceStage = 'raw' | 'compiler' | 'speechNormalised' | 'semantic' | 'speechProposals' | 'canonicalProposals' | 'resolvedProposals' | 'reviewProjection' | 'reviewRoundTrip';
const TRACE_STAGES: TraceStage[] = ['raw', 'compiler', 'speechNormalised', 'semantic', 'speechProposals', 'canonicalProposals', 'resolvedProposals', 'reviewProjection', 'reviewRoundTrip'];
const TRACE_CATEGORIES: TraceAnchorCategory[] = ['action', 'person', 'date', 'time', 'place', 'negation', 'condition', 'dependency', 'object', 'context', 'quantity', 'qualifier', 'term', 'intent'];

function normaliseForSearch(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function traceProposal(proposal: ReturnType<typeof interpretCapture>['proposals'][number]) {
  return {
    proposalId: proposal.proposalId,
    actId: proposal.actId ?? null,
    operation: proposal.operation,
    summary: proposal.summary,
    sourceText: proposal.sourceText ?? null,
    surfaceDate: proposal.surfaceDate ?? null,
    dueDate: proposal.dueDate ?? null,
    intendedTime: proposal.intendedTime ?? null,
    timeRole: proposal.timeRole ?? null,
    triggerCondition: proposal.triggerCondition ?? null,
    estimateMins: proposal.estimateMins ?? null,
    jobId: proposal.jobId ?? null,
    locationText: proposal.locationText ?? null,
    blocked: proposal.blocked ?? false,
    blockReason: proposal.blockReason ?? null,
    confidence: proposal.confidence ?? null,
    reason: proposal.reason ?? null,
    legacyFields: proposal.legacyFields ?? {},
  };
}

function traceOne(input: string, source: TraceSource) {
  const speech = processCaptureSpeech({ text: input, todayIso: TODAY });
  const compilerText = cleanCaptureTranscript(input);
  const traceCapture: { value?: CaptureInterpretationTrace } = {};
  const interpreted = interpretCapture({
    text: input,
    source,
    todayIso: TODAY,
    // Reuse the exact artifact in both modes so act IDs and evidence are
    // observed from the same interpretation pass that creates proposals.
    speechResult: speech,
    trace: (trace) => { traceCapture.value = trace; },
  });
  const resolved = resolveCaptureProposals({
    rawText: input,
    proposals: interpreted.proposals,
    context: {
      tasks: [],
      jobs: [
        { id: 'job-mellons', name: 'Mellons Bay' },
        { id: 'job-riverside', name: 'Riverside Apartments', aliases: ['Riverside'] },
        { id: 'job-hobson', name: 'Hobson Street', aliases: ['Hobsen Street', 'Hobsen'] },
      ],
      places: [
        { id: 'place-mellons', name: 'Mellons Bay' },
        { id: 'place-riverside', name: 'Riverside Apartments', keywords: ['Riverside', 'the apartments'] },
        { id: 'place-hobson', name: 'Hobson Street', keywords: ['Hobson', 'Hobsen'] },
      ],
    },
  });
  const review = resolved.map((proposal) => captureProposalToReviewed(proposal));
  const reviewRoundTrip = reviewedProposalsToCaptureInterpretation(input, review, undefined, TODAY);

  const semantic = speech.pipeline.interpretation?.semantic;
  const semanticActs = semantic?.acts ?? [];
  const decisions = speech.decision?.actDecisions ?? [];

  const semanticEvidenceText = [
    semantic?.rawText,
    semantic?.normalisedText,
    ...semanticActs.flatMap((act) => [
      act.rawSpan, act.kind, act.polarity, act.actionVerb, act.objectText, act.subjectText,
      act.sourceSpeaker, act.temporalRaw, act.temporalRelation, act.temporalResolvedDate,
      act.certainty, act.commitment, act.condition?.raw, act.dependency?.raw,
      ...(act.references ?? []).flatMap((reference) => [reference.pronoun, reference.resolvedTo]),
      ...(act.entityLinks ?? []).map((link) => link.label),
      ...(act.corrections ?? []).flatMap((correction) => [correction.from, correction.to, correction.marker]),
    ]),
    ...decisions.flatMap((decision) => [decision.action, decision.reason, decision.proposedSummary]),
  ].filter((value): value is string => typeof value === 'string').join(' ');

  const proposalEvidenceText = (proposals: typeof resolved) => proposals.map((proposal) => [
    proposal.summary, proposal.sourceText, proposal.surfaceDate, proposal.dueDate,
    proposal.intendedTime, proposal.timeRole, proposal.triggerCondition,
    proposal.locationText, proposal.jobId, proposal.blockReason,
    JSON.stringify(proposal.legacyFields ?? {}),
  ].filter(Boolean).join(' ')).join(' ');

  const reviewEvidenceText = review.map((proposal) => JSON.stringify(proposal)).join(' ');
  const speechProposalEvidenceText = speech.proposals.map((proposal) => JSON.stringify(proposal)).join(' ');
  const stages = {
    raw: input,
    compiler: compilerText,
    speechNormalised: speech.normalisedText,
    semantic: semanticEvidenceText,
    speechProposals: speechProposalEvidenceText,
    canonicalProposals: proposalEvidenceText(interpreted.proposals),
    resolvedProposals: proposalEvidenceText(resolved),
    reviewProjection: reviewEvidenceText,
    reviewRoundTrip: proposalEvidenceText(reviewRoundTrip.proposals),
  };

  const contains = (haystack: string, needle: string) =>
    normaliseForSearch(haystack).includes(normaliseForSearch(needle));

  return {
    source,
    rawText: input,
    stages,
    speech: {
      outcome: speech.outcome,
      uiMode: speech.uiMode,
      confidence: speech.confidence,
      reasons: speech.reasons,
      evidenceTrail: speech.evidenceTrail,
      normalisedText: speech.normalisedText,
      transcriptRepairs: speech.pipeline.interpretation?.transcriptRepairs ?? [],
      corrections: speech.pipeline.interpretation?.corrections ?? [],
      proposals: speech.proposals.map((proposal) => ({
        actId: proposal.actId,
        kind: proposal.kind,
        summary: proposal.summary,
        actionVerb: proposal.actionVerb ?? null,
        objectText: proposal.objectText ?? null,
        temporalRaw: proposal.temporalRaw ?? null,
        temporalResolvedDate: proposal.temporalResolvedDate ?? null,
        temporalRelation: proposal.temporalRelation ?? null,
        entityLinks: proposal.entityLinks ?? [],
        conditionRaw: proposal.conditionRaw ?? null,
        polarity: proposal.polarity,
        blocked: proposal.blocked,
        reason: proposal.reason,
      })),
      semanticActs: semanticActs.map((act) => ({
        id: act.id,
        kind: act.kind,
        rawSpan: act.rawSpan,
        actionVerb: act.actionVerb ?? null,
        objectText: act.objectText ?? null,
        subjectText: act.subjectText ?? null,
        sourceSpeaker: act.sourceSpeaker ?? null,
        polarity: act.polarity,
        temporalRaw: act.temporalRaw ?? null,
        temporalRelation: act.temporalRelation ?? null,
        temporalResolvedDate: act.temporalResolvedDate ?? null,
        certainty: act.certainty ?? null,
        commitment: act.commitment ?? null,
        condition: act.condition ?? null,
        dependency: act.dependency ?? null,
        references: act.references ?? [],
        entityLinks: act.entityLinks ?? [],
        corrections: act.corrections ?? [],
        evidence: act.evidence,
        confidence: act.confidence,
        blocksTaskCreation: act.blocksTaskCreation,
        requiresClarification: act.requiresClarification ?? false,
      })),
      decisions,
      collection: speech.collection ? {
        intentType: speech.collection.intent.type,
        blocksTaskCreate: speech.collection.blocksTaskCreate,
        reasons: speech.collection.intent.reasons,
      } : null,
    },
    segmentationEvidence: {
      semanticActSpans: semanticActs.map((act) => ({ actId: act.id, rawSpan: act.rawSpan })),
      proposalSourceSpans: interpreted.proposals.map((proposal) => ({
        proposalId: proposal.proposalId,
        actId: proposal.actId ?? null,
        sourceText: proposal.sourceText ?? null,
        reason: proposal.reason ?? null,
      })),
      semanticActsWithoutProposal: semanticActs
        .filter((act) => !interpreted.proposals.some((proposal) => proposal.actId === act.id))
        .map((act) => ({ actId: act.id, rawSpan: act.rawSpan, kind: act.kind })),
      proposalsWithoutSemanticAct: interpreted.proposals
        .filter((proposal) => !proposal.actId)
        .map((proposal) => ({ proposalId: proposal.proposalId, sourceText: proposal.sourceText ?? null, reason: proposal.reason ?? null })),
      note: 'Observable act/proposal span mapping plus optional internal segmentation/recovery trace. The trace is produced only when explicitly requested by this diagnostic test.',
      internalTrace: traceCapture.value ?? null,
    },
    capture: {
      outcome: interpreted.outcome,
      proposals: interpreted.proposals.map(traceProposal),
      resolved: resolved.map(traceProposal),
      review,
      reviewRoundTrip: reviewRoundTrip.proposals.map(traceProposal),
      commitEligibility: resolved.map((proposal) => ({
        proposalId: proposal.proposalId,
        eligible: !proposal.blocked && !!proposal.summary.trim() &&
          proposal.selected !== false && proposal.status !== 'excluded' &&
          proposal.operation !== 'link',
        reasons: [
          ...(proposal.blocked ? [proposal.blockReason || 'blocked'] : []),
          ...(!proposal.summary.trim() ? ['empty_summary'] : []),
          ...(proposal.selected === false ? ['not_selected'] : []),
          ...(proposal.status === 'excluded' ? ['excluded'] : []),
          ...(proposal.operation === 'link' ? ['link_not_committed_by_capture_c3'] : []),
        ],
      })),
    },
    expectedMode: CASES.find((item) => item.input === input)!.expectedMode,
    anchorPresence: Object.fromEntries(CASES.find((item) => item.input === input)!.anchors.map((anchor) => [
      anchor.value,
      {
        category: anchor.category,
        stages: Object.fromEntries(Object.entries(stages).map(([stage, value]) => [
          stage,
          contains(value, anchor.value),
        ])),
      },
    ])),
  };
}

describe('Stage 1 Capture pipeline trace — diagnostic only', () => {
  it('records source evidence through semantic acts, canonical proposals, grounding and review without writing', () => {
    const records = CASES.flatMap((item) => ([
      { id: item.id, input: item.input, expectedMode: item.expectedMode, trace: traceOne(item.input, 'text') },
      { id: item.id, input: item.input, expectedMode: item.expectedMode, trace: traceOne(item.input, 'speech_transcript') },
    ]));

    const summary = {
      benchmark: 'capture-stage-1-pipeline-trace-v1',
      purpose: 'diagnostic boundary observations; no expected label is treated as gold and no writes occur',
      fixedTextCases: CASES.length,
      executionPaths: ['typed text', 'fixed transcript through speech adapter and Capture'],
      acousticAsrMeasured: false,
      writesPerformed: false,
      anchorRetentionByCategory: TRACE_CATEGORIES.map((category) => ({
        category,
        byStage: TRACE_STAGES.map((stage) => {
          const proposalStage = ['speechProposals', 'canonicalProposals', 'resolvedProposals', 'reviewProjection', 'reviewRoundTrip'].includes(stage);
          const eligibleRecords = proposalStage
            ? records.filter((record) => record.expectedMode === 'task')
            : records;
          let present = 0;
          let total = 0;
          for (const record of eligibleRecords) {
            const fixture = CASES.find((item) => item.id === record.id)!;
            for (const anchor of fixture.anchors) {
              if (anchor.category !== category) continue;
              total += 1;
              if (record.trace.anchorPresence[anchor.value].stages[stage]) present += 1;
            }
          }
          return { stage, present, total, rate: total ? Number((present / total).toFixed(3)) : null };
        }),
      })),
      records,
    };

    console.info('\nCAPTURE_STAGE_1_PIPELINE_TRACE=' + JSON.stringify(summary));
    expect(records).toHaveLength(CASES.length * 2);
    expect(summary.anchorRetentionByCategory.length).toBe(TRACE_CATEGORIES.length);
    expect(summary.anchorRetentionByCategory.every((category) => category.byStage.length === TRACE_STAGES.length)).toBe(true);
    expect(records.every((record) => record.trace.rawText === record.input)).toBe(true);
    expect(records.every((record) => Array.isArray(record.trace.speech.proposals))).toBe(true);
    expect(records.every((record) => Array.isArray(record.trace.capture.proposals))).toBe(true);
    expect(records.every((record) => Array.isArray(record.trace.segmentationEvidence.internalTrace?.dayAnchorSegments))).toBe(true);
    expect(records.every((record) => Array.isArray(record.trace.segmentationEvidence.internalTrace?.recoveredActionCandidates))).toBe(true);
    expect(records.every((record) => Array.isArray(record.trace.segmentationEvidence.internalTrace?.suppressedSpeechProposals))).toBe(true);

    const multiAct = records.filter((record) => record.id === 'multi-act-job-scope');
    expect(multiAct.every((record) => record.trace.capture.review.some((proposal) =>
      proposal.intendedTime === '14:00' && proposal.timeRole === 'act'
    ))).toBe(true);
    expect(multiAct.every((record) => record.trace.capture.review.some((proposal) =>
      proposal.jobId === 'job-riverside' && proposal.locationText === 'Riverside Apartments'
    ))).toBe(true);
    expect(multiAct.every((record) => record.trace.capture.reviewRoundTrip.some((proposal) =>
      proposal.intendedTime === '14:00' && proposal.timeRole === 'act'
    ))).toBe(true);
    expect(multiAct.every((record) => record.trace.capture.reviewRoundTrip.some((proposal) =>
      proposal.jobId === 'job-riverside' && proposal.locationText === 'Riverside Apartments'
    ))).toBe(true);

    const deleteTask = records.filter((record) => record.id === 'false-negative-conditional-delete');
    expect(deleteTask.every((record) => record.trace.speech.collection === null)).toBe(true);
    expect(deleteTask.every((record) => record.trace.speech.proposals.length === 1)).toBe(true);
    expect(deleteTask.every((record) => record.trace.capture.proposals.some((proposal) =>
      /delete.*old mockup/i.test([proposal.summary, proposal.sourceText ?? ''].join(' ')) && proposal.blocked === false
    ))).toBe(true);

    const positiveControl = records.filter((record) => record.id === 'clear-positive-control');
    expect(positiveControl.every((record) => record.trace.capture.proposals.some((proposal) =>
      /Morgan/i.test(proposal.summary) && proposal.locationText === null &&
      !((proposal.legacyFields?.entityLinks as Array<{kind?: string}> | undefined) ?? []).some((link) => link.kind === 'place')
    ))).toBe(true);
    expect(positiveControl.every((record) => record.trace.capture.review.every((proposal) =>
      !/Morgan/i.test(proposal.summary) || proposal.locationText == null
    ))).toBe(true);
    expect(positiveControl.every((record) => record.trace.capture.reviewRoundTrip.every((proposal) =>
      !/Morgan/i.test(proposal.summary) || proposal.locationText == null
    ))).toBe(true);
    expect(records.every((record) => record.trace.capture.resolved.length === record.trace.capture.proposals.length)).toBe(true);
    expect(records.every((record) => record.trace.capture.review.length === record.trace.capture.resolved.length)).toBe(true);
  });
});
