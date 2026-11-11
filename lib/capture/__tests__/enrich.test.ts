import { describe, expect, it, vi } from 'vitest';
import { commitCaptureProposals } from '../commit';
import { enrichCaptureInterpretation } from '../enrich';
import type { CaptureInterpretation } from '../proposal';
import type { CaptureGraphContext } from '../resolve';
const base: CaptureInterpretation = { rawText: 'Call Ben for Riverside Apartments', outcome: 'single', proposals: [{
  proposalId: 'p1', operation: 'create', summary: 'Call Ben', sourceText: 'Call Ben', reason: 'positive_action', blocked: false,
}] };
const graph: CaptureGraphContext = { jobs: [{ id: 'job-1', name: 'Riverside Apartments' }],
  tasks: [{ id: 'task-1', text: 'Call Ben', status: 'open' }], places: [] };
describe('enrichCaptureInterpretation', () => {
  it('returns the identical interpretation when enrichment is unavailable', () => {
    expect(enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText, suggestions: null })).toBe(base);
  });
  it('adds a grounded hedged concrete act for review', () => {
    const rawText = 'Pick up samples from North Gate if there is time';
    const result = enrichCaptureInterpretation({ interpretation: { rawText, outcome: 'none', proposals: [] }, graph, rawText,
      suggestions: { additionalProposals: [{ summary: 'Pick up samples from North Gate',
        sourceText: 'Pick up samples from North Gate if there is time', reason: 'Concrete conditional action' }] } });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({ operation: 'create', summary: 'Pick up samples from North Gate',
      timeRole: 'unknown', selected: true, status: 'pending', legacyFields: { geminiSuggested: true } });
  });
  it('does not import a neighbouring act date into a grounded conditional act', () => {
    const rawText = 'Call Ben tomorrow. Pick up samples from North Gate if there is time';
    const first = { ...base.proposals[0], dueDate: '2026-11-12', surfaceDate: null };
    const result = enrichCaptureInterpretation({ interpretation: { rawText, outcome: 'single', proposals: [first] }, graph, rawText,
      suggestions: { additionalProposals: [{ summary: 'Pick up samples from North Gate', sourceText: 'Pick up samples from North Gate if there is time', condition: 'if there is time' }] } });
    expect(result.proposals[1]).toMatchObject({ dueDate: null, surfaceDate: null, timeRole: 'conditional' });
  });
  it('rejects model proposals carrying act-local dates instead of deterministic temporal interpretation', () => {
    const rawText = 'Pick up samples from North Gate on Friday if there is time';
    const result = enrichCaptureInterpretation({ interpretation: { rawText, outcome: 'none', proposals: [] }, graph, rawText,
      suggestions: { additionalProposals: [{ summary: 'Pick up samples from North Gate', sourceText: rawText, condition: 'if there is time' }] } });
    expect(result.proposals).toHaveLength(0);
  });
  it('rejects an ungrounded extra act', () => {
    const rawText = 'Call Ben tomorrow';
    const result = enrichCaptureInterpretation({ interpretation: { rawText, outcome: 'none', proposals: [] }, graph, rawText,
      suggestions: { additionalProposals: [{ summary: 'Buy a new laptop', sourceText: 'Buy a new laptop' }] } });
    expect(result.proposals).toHaveLength(0);
  });
  it('applies valid graph job links only to empty links', () => {
    const result = enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText,
      suggestions: { jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.92 }] } });
    expect(result.proposals[0].jobId).toBe('job-1');
    const alreadyLinked = { ...base, proposals: [{ ...base.proposals[0], jobId: 'c4-job' }] };
    const untouched = enrichCaptureInterpretation({ interpretation: alreadyLinked, graph, rawText: base.rawText,
      suggestions: { jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.99 }] } });
    expect(untouched.proposals[0].jobId).toBe('c4-job');
  });
  it('does not guess between multiple mentioned jobs', () => {
    const ambiguous = { ...base, rawText: 'Call Ben for Riverside Apartments and Riverside Renovation' };
    const result = enrichCaptureInterpretation({ interpretation: ambiguous,
      graph: { ...graph, jobs: [{ id: 'job-1', name: 'Riverside Apartments' }, { id: 'job-2', name: 'Riverside Renovation' }] },
      rawText: ambiguous.rawText, suggestions: { jobSuggestions: [{ proposalId: 'p1', jobId: 'job-1', confidence: 0.99 }] } });
    expect(result.proposals[0].jobId).toBeUndefined();
  });
  it('suggests updates only to open tasks in the graph', () => {
    const result = enrichCaptureInterpretation({ interpretation: base, graph, rawText: base.rawText,
      suggestions: { taskUpdateSuggestions: [{ proposalId: 'p1', existingTaskId: 'task-1', confidence: 0.9 }] } });
    expect(result.proposals[0]).toMatchObject({ operation: 'update', existingTaskId: 'task-1', legacyFields: { geminiSuggested: true } });
    const invalid = enrichCaptureInterpretation({ interpretation: base, graph: { ...graph, tasks: [{ id: 'closed', text: 'Call Ben', status: 'done' }] },
      rawText: base.rawText, suggestions: { taskUpdateSuggestions: [{ proposalId: 'p1', existingTaskId: 'closed', confidence: 0.99 }] } });
    expect(invalid.proposals[0].existingTaskId).toBeUndefined();
  });
  it('does not write during enrichment; selected review proposals use the canonical commit executor', async () => {
    const rawText = 'Pick up samples from North Gate if there is time';
    const enriched = enrichCaptureInterpretation({ interpretation: { rawText, outcome: 'none', proposals: [] }, graph, rawText,
      suggestions: { additionalProposals: [{ summary: 'Pick up samples from North Gate', sourceText: rawText }] } });
    const write = vi.fn().mockResolvedValue('created-task');
    expect(write).not.toHaveBeenCalled();
    await commitCaptureProposals({ rawText, proposals: enriched.proposals, write, context: {} });
    expect(write).toHaveBeenCalledTimes(1);
  });
});
