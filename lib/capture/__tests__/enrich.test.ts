import { describe, expect, it, vi } from 'vitest';
import { commitCaptureProposals } from '../commit';
import { enrichCaptureInterpretation } from '../enrich';
import { decideCaptureGeminiSuggestion, type CaptureInterpretation } from '../proposal';
import type { CaptureGraphContext } from '../resolve';
const base: CaptureInterpretation = { rawText: 'Call Ben for Riverside Apartments', outcome: 'single', proposals: [{
  proposalId: 'p1', operation: 'create', summary: 'Call Ben', sourceText: 'Call Ben for Riverside Apartments', reason: 'positive_action', blocked: false,
}] };
const graph: CaptureGraphContext = { jobs: [{ id: 'job-1', name: 'Riverside Apartments' }],
  tasks: [{ id: 'task-1', text: 'Call Ben', status: 'open' }], places: [] };
describe('enrichCaptureInterpretation', () => {
  it('returns the identical interpretation when enrichment is unavailable', () => {
    expect(enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText, suggestions: null })).toBe(base);
  });
  it('cannot add, drop, split, or re-date deterministic acts', () => {
    const rawText = 'Call Ben tomorrow. Pick up samples from North Gate if there is time';
    const first = { ...base.proposals[0], dueDate: '2026-11-12', surfaceDate: null };
    const second = { ...base.proposals[0], proposalId: 'p2', summary: 'Pick up samples', sourceText: 'Pick up samples from North Gate if there is time' };
    const interpretation: CaptureInterpretation = { rawText, outcome: 'multiple', proposals: [first, second] };
    const result = enrichCaptureInterpretation({ interpretation, graph, rawText, suggestions: {
      additionalProposals: [
        { summary: 'Buy a new laptop', sourceText: 'Buy a new laptop' },
        { summary: 'Pick up samples from North Gate', sourceText: 'Pick up samples from North Gate if there is time', condition: 'if there is time' },
      ],
    } });
    expect(result.proposals.map((proposal) => proposal.proposalId)).toEqual(['p1', 'p2']);
    expect(result.proposals[0].dueDate).toBe('2026-11-12');
    expect(result.proposals[1].timeRole).toBeUndefined();
    expect(result.outcome).toBe('multiple');
  });
  it('stages valid graph job links as optional suggestions and never overwrites C4 links', () => {
    const result = enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText,
      suggestions: { jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.92 }] } });
    expect(result.proposals[0].jobId).toBeUndefined();
    expect(result.proposals[0].legacyFields?.geminiSuggestions).toMatchObject([{ field: 'jobId', baseValue: null, suggestedValue: 'job-1', status: 'pending' }]);
    expect(decideCaptureGeminiSuggestion(result.proposals[0], 'jobId', 'accept').jobId).toBe('job-1');
    const alreadyLinked = { ...base, proposals: [{ ...base.proposals[0], jobId: 'c4-job' }] };
    const untouched = enrichCaptureInterpretation({ interpretation: alreadyLinked, graph, rawText: base.rawText,
      suggestions: { jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.99 }] } });
    expect(untouched.proposals[0].jobId).toBe('c4-job');
  });
  it('stages grounded duration and place hypotheses for explicit review, never overwriting resolved fields', () => {
    const rawText = 'Call Ben at Mellons Bay';
    const proposal = { ...base.proposals[0], sourceText: 'Call Ben at Mellons Bay', estimateMins: null, locationText: null };
    const context = { ...graph, places: [{ id: 'place-1', name: 'Mellons Bay', keywords: ['MBay'] }] };
    const result = enrichCaptureInterpretation({
      interpretation: { ...base, rawText, proposals: [proposal] },
      graph: context,
      rawText,
      suggestions: {
        estimateSuggestions: [{ proposalId: 'p1', estimateMins: 35, confidence: 0.91 }],
        placeSuggestions: [{ proposalId: 'p1', locationText: 'Mellons Bay', confidence: 0.94 }],
      },
    });
    expect(result.proposals[0]).toMatchObject({
      estimateMins: null,
      locationText: null,
      legacyFields: {
        geminiSuggested: true,
        geminiSuggestions: [
          { field: 'estimateMins', baseValue: null, suggestedValue: 35, status: 'pending' },
          { field: 'locationText', baseValue: null, suggestedValue: 'Mellons Bay', status: 'pending' },
        ],
      },
    });
    const acceptedDuration = decideCaptureGeminiSuggestion(result.proposals[0], 'estimateMins', 'accept');
    expect(acceptedDuration.estimateMins).toBe(35);
    const ignoredPlace = decideCaptureGeminiSuggestion(acceptedDuration, 'locationText', 'ignore');
    expect(ignoredPlace.locationText).toBeNull();
    expect(ignoredPlace.legacyFields?.geminiSuggestions).toMatchObject([
      { field: 'estimateMins', status: 'accepted' },
      { field: 'locationText', status: 'ignored' },
    ]);

    const alreadyResolved = enrichCaptureInterpretation({
      interpretation: { ...base, rawText, proposals: [{ ...proposal, estimateMins: 20, locationText: 'Existing C4 place' }] },
      graph: context,
      rawText,
      suggestions: {
        estimateSuggestions: [{ proposalId: 'p1', estimateMins: 90, confidence: 0.99 }],
        placeSuggestions: [{ proposalId: 'p1', locationText: 'Mellons Bay', confidence: 0.99 }],
      },
    });
    expect(alreadyResolved.proposals[0]).toMatchObject({ estimateMins: 20, locationText: 'Existing C4 place' });
  });
  it('never lets a late accepted suggestion overwrite a manual review edit', () => {
    const staged = enrichCaptureInterpretation({
      interpretation: base,
      graph,
      rawText: base.rawText,
      suggestions: { titleRevisions: [{ proposalId: 'p1', summary: 'Call Ben about the Riverside Apartments' }] },
    }).proposals[0];
    const manuallyEdited = { ...staged, summary: 'My own title' };
    const accepted = decideCaptureGeminiSuggestion(manuallyEdited, 'summary', 'accept');
    expect(accepted.summary).toBe('My own title');
    expect(accepted.legacyFields?.geminiSuggestions).toMatchObject([
      { field: 'summary', status: 'superseded' },
    ]);
  });
  it('does not guess between multiple mentioned jobs', () => {
    const ambiguous = { ...base, rawText: 'Call Ben for Riverside Apartments and Riverside Renovation', proposals: [{ ...base.proposals[0], sourceText: 'Call Ben for Riverside Apartments and Riverside Renovation' }] };
    const result = enrichCaptureInterpretation({ interpretation: ambiguous,
      graph: { ...graph, jobs: [{ id: 'job-1', name: 'Riverside Apartments' }, { id: 'job-2', name: 'Riverside Renovation' }] },
      rawText: ambiguous.rawText, suggestions: { jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.99 }] } });
    expect(result.proposals[0].jobId).toBeUndefined();
  });
  it('does not attach a job or place mentioned only by a neighbouring act', () => {
    const rawText = 'Call Ben tomorrow. At Riverside Apartments, invoice James.';
    const proposal = { ...base.proposals[0], sourceText: 'Call Ben tomorrow' };
    const result = enrichCaptureInterpretation({
      interpretation: { ...base, rawText, proposals: [proposal] },
      graph: { ...graph, places: [{ id: 'place-1', name: 'Riverside Apartments' }] },
      rawText,
      suggestions: {
        jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.99 }],
        placeSuggestions: [{ proposalId: 'p1', locationText: 'Riverside Apartments', confidence: 0.99 }],
      },
    });
    expect(result.proposals[0].jobId).toBeUndefined();
    expect(result.proposals[0].locationText).toBeUndefined();
  });
  it('suggests updates only to open tasks in the graph', () => {
    const result = enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText,
      suggestions: { taskUpdateSuggestions: [{ proposalId: 'p1', existingTaskId: 'task-1', confidence: 0.9 }] } });
    expect(result.proposals[0]).toMatchObject({ operation: 'create', existingTaskId: undefined, legacyFields: { geminiSuggested: true, geminiSuggestions: [{ field: 'existingTaskId', suggestedValue: 'task-1', status: 'pending' }] } });
    expect(decideCaptureGeminiSuggestion(result.proposals[0], 'existingTaskId', 'accept')).toMatchObject({ operation: 'update', existingTaskId: 'task-1' });
    const invalid = enrichCaptureInterpretation({ interpretation: base, graph: { ...graph, tasks: [{ id: 'closed', text: 'Call Ben', status: 'done' }] },
      rawText: base.rawText, suggestions: { taskUpdateSuggestions: [{ proposalId: 'p1', existingTaskId: 'closed', confidence: 0.99 }] } });
    expect(invalid.proposals[0].existingTaskId).toBeUndefined();
  });
  it('does not write or alter proposal selection during enrichment; reviewed items use the canonical commit executor', async () => {
    const enriched = enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText,
      suggestions: { titleRevisions: [{ proposalId: 'p1', summary: 'Call Ben about the Riverside Apartments' }] } });
    const write = vi.fn().mockResolvedValue('created-task');
    expect(write).not.toHaveBeenCalled();
    expect(enriched.proposals).toHaveLength(1);
    expect(enriched.proposals[0].selected).toBeUndefined();
    await commitCaptureProposals({ rawText: base.rawText, proposals: enriched.proposals.map((item) => ({ ...item, selected: true })), write, context: {} });
    expect(write).toHaveBeenCalledTimes(1);
  });
});
