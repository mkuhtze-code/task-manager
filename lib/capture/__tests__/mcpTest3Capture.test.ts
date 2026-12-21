import { describe, expect, it, vi } from 'vitest';
import { interpretServerCapture, type ServerCaptureContext } from '../serverCapture';
import { resolveCaptureProposals, type CaptureGraphContext } from '../resolve';
import { commitCaptureProposals } from '../commit';
import { ensureCaptureKept } from '../draftFallback';
import { detectCaptureMeetingFields } from '../meetingIntent';
import { stripSubtaskVerb, subtaskRequestIdFor } from '../proposalCommitId';

const TODAY = '2026-12-21';

function context(graph: Partial<CaptureGraphContext> = {}): ServerCaptureContext {
  return {
    graph: { tasks: [], jobs: [], places: [], ...graph },
    acceptedCorrections: [],
    learnedEvidence: [],
  };
}

function interpret(text: string, graph: Partial<CaptureGraphContext> = {}) {
  const fullGraph: CaptureGraphContext = { tasks: [], jobs: [], places: [], ...graph };
  const interpreted = interpretServerCapture({
    text,
    userId: 'u',
    todayIso: TODAY,
    context: context(graph),
  });
  const resolved = resolveCaptureProposals({ rawText: text, proposals: interpreted.proposals, context: fullGraph });
  return { interpreted, resolved };
}

describe('MCP test 3 capture regressions', () => {
  it('keeps the label prefix and the trailing deadline wording in the title', () => {
    const { interpreted, resolved } = interpret('ZZ TEST send the invoice to Pete, needs to be done by Friday');
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0]).toMatchObject({
      summary: 'ZZ TEST Send the invoice to Pete, needs to be done by Friday',
      dueDate: '2026-12-25',
    });
    expect(resolved[0].summary).toContain('ZZ TEST');
  });

  it('drops actionless label-only split fragments', () => {
    const { interpreted, resolved } = interpret(
      'ZZ TEST remind me to check the weather before the roof job at 7am on Wednesday',
    );
    expect(interpreted.proposals.map((proposal) => proposal.summary)).toEqual(['check the weather']);
    expect(resolved.every((proposal) => proposal.summary !== 'ZZ TEST')).toBe(true);
  });

  it('turns a phone call into a call meeting with the person and the afternoon clock', () => {
    const { interpreted } = interpret('phone call with the council at 4:30 tomorrow');
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0]).toMatchObject({
      summary: 'Call the council',
      meetingKind: 'call',
      meetingPerson: 'council',
      dueDate: '2026-12-22',
      intendedTime: '16:30',
    });
  });

  it('turns a meeting capture into a meeting record with person, location and time', () => {
    const { interpreted } = interpret(
      'ZZ TEST meeting with Dave Thompson at the Albany yard on Wednesday at 10am',
    );
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0]).toMatchObject({
      meetingKind: 'meeting',
      meetingPerson: 'Dave Thompson',
      locationText: 'Albany yard',
      dueDate: '2026-12-23',
      intendedTime: '10:00',
    });
    expect(interpreted.proposals[0].summary).toContain('ZZ TEST');
  });

  it('keeps a bare ring-the-surveyor action as a normal task, not a call meeting', () => {
    const { interpreted } = interpret('Ring the Kilmore surveyor about the boundary line');
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0].meetingKind ?? null).toBeNull();
    expect(interpreted.proposals[0].summary).toMatch(/^Ring the Kilmore surveyor/i);
  });

  it('keeps an explicit morning clock but moves an ambiguous 1-7 clock to the afternoon', () => {
    const morning = interpret('Call the plumber tomorrow at 8am').interpreted.proposals[0];
    expect(morning.intendedTime).toBe('08:00');
    const explicitAm = interpret('Call the plumber tomorrow at 4:30am').interpreted.proposals[0];
    expect(explicitAm.intendedTime).toBe('04:30');
    const afternoon = interpret('Inspect the roof at 4:30 tomorrow').interpreted.proposals[0];
    expect(afternoon.intendedTime).toBe('16:30');
  });

  it('strips the whole email signature and footer block without losing the action', () => {
    const text = [
      'Send the revised quote to Sam by Friday.',
      'Email and any attachments are confidential.',
      'Kind regards, Outlast Roofing Ltd, 021 000 000',
    ].join('\n');
    const { interpreted } = interpret(text);
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0].summary).toMatch(/Send the revised quote to Sam/i);
    const summaries = interpreted.proposals.map((proposal) => proposal.summary).join(' | ');
    expect(summaries).not.toMatch(/confidential|Kind regards|Outlast Roofing/i);
    expect((interpreted.ignored ?? []).some((item) => /confidential|Outlast Roofing/i.test(item.sourceText))).toBe(true);
  });

  it('does not turn a signature-only capture into a task or raw draft', () => {
    const text = 'Email and any attachments are confidential.\nKind regards, Outlast Roofing Ltd, 021 000 000';
    const { interpreted } = interpret(text);
    expect(interpreted.proposals).toHaveLength(0);
    expect(ensureCaptureKept({ rawText: text, proposals: interpreted.proposals })).toHaveLength(0);
  });

  it('attaches an add-to-parent capture as a subtask with the verb stripped', async () => {
    const parentId = 'bca87b20-abe3-4a07-8a27-2c5ff7c219df';
    const { interpreted } = interpret('add torch-on membrane to ZZ TEST Buy gaskets for the ladder', {
      tasks: [{ id: parentId, text: 'ZZ TEST Buy gaskets for the ladder', status: 'pending' }],
    });
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0]).toMatchObject({
      summary: 'Torch-on membrane',
      subtaskParentTaskId: parentId,
    });
    const appendSubtask = vi.fn(async () => 1);
    const result = await commitCaptureProposals({
      rawText: 'add torch-on membrane to ZZ TEST Buy gaskets for the ladder',
      proposals: interpreted.proposals,
      write: vi.fn(),
      appendSubtask,
    });
    expect(result.completed).toBe(true);
    expect(appendSubtask).toHaveBeenCalledWith(parentId, 'Torch-on membrane');
    expect(stripSubtaskVerb('add torch-on membrane')).toBe('torch-on membrane');
    const requestId = subtaskRequestIdFor(parentId, 'Torch-on membrane');
    expect(requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(subtaskRequestIdFor(parentId, 'Torch-on membrane')).toBe(requestId);

    const verbAppend = vi.fn(async () => 1);
    const verbCommit = await commitCaptureProposals({
      rawText: 'add torch-on membrane to ZZ TEST Buy gaskets for the ladder',
      proposals: [{
        proposalId: 'p-verb', operation: 'create', summary: 'Add torch-on membrane',
        subtaskParentTaskId: parentId, subtaskParentName: 'ZZ TEST Buy gaskets for the ladder',
        selected: true, status: 'pending',
      }],
      write: vi.fn(),
      appendSubtask: verbAppend,
    });
    expect(verbCommit.proposals[0].summary).toBe('Torch-on membrane');
    expect(verbAppend).toHaveBeenCalledWith(parentId, 'Torch-on membrane');
  });

  it('links a matching job by its address and keeps an explicit street address as location', () => {
    const matched = interpret('measure up the ridge flashing at 88 Matakana Valley Road', {
      jobs: [{ id: 'job-matakana', name: 'Matakana Valley Road', aliases: ['88 Matakana Valley Road'] }],
    });
    expect(matched.resolved[0]).toMatchObject({
      jobId: 'job-matakana',
      locationText: '88 Matakana Valley Road',
    });
    expect(matched.resolved[0].legacyFields?.explicitAddress).toBe(true);

    const unmatched = interpret('measure up the ridge flashing at 88 Matakana Valley Road');
    expect(unmatched.resolved[0].jobId ?? null).toBeNull();
    expect(unmatched.resolved[0].locationText).toBe('88 Matakana Valley Road');
    expect(unmatched.resolved[0].legacyFields?.jobCreationOffer).toMatchObject({
      locationText: '88 Matakana Valley Road',
      reason: 'no_matching_job',
    });
  });

  it('keeps the roof inspection time and the 9 hour estimate', () => {
    const { interpreted } = interpret('roof inspection at 8am tomorrow, it will take 9 hours');
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0]).toMatchObject({
      meetingKind: 'inspection',
      dueDate: '2026-12-22',
      intendedTime: '08:00',
      estimateMins: 540,
    });
  });

  it('flags a same-time different-place contradiction as two flagged proposals, not one merged task', () => {
    const { interpreted } = interpret(
      'be in Whangarei at 2pm tomorrow and also be in Pukekohe at 2pm tomorrow',
    );
    expect(interpreted.proposals).toHaveLength(2);
    expect(interpreted.proposals.map((proposal) => proposal.locationText)).toEqual(['Whangarei', 'Pukekohe']);
    expect(interpreted.proposals.every((proposal) => proposal.contradiction?.kind === 'same_time_different_places')).toBe(true);
    expect(interpreted.proposals.every((proposal) => proposal.blocked === false)).toBe(true);
    expect(interpreted.proposals[0].contradiction?.message).toMatch(/Whangarei and Pukekohe.*14:00.*2026-12-22/);
  });

  it('splits a weakly punctuated merged capture at the action boundary', () => {
    const { interpreted } = interpret(
      'ZZ TEST call the council about the roof inspection with confirm the flashing tomorrow',
    );
    const combined = interpreted.proposals.map((proposal) => proposal.summary).join(' | ');
    expect(combined).not.toMatch(/inspection with confirm/i);
    expect(interpreted.proposals.some((proposal) => /confirm the flashing/i.test(proposal.summary))).toBe(true);
  });

  it('never asks a blocking question during capture', () => {
    const inputs = [
      'ZZ TEST remind me to check the weather before the roof job at 7am on Wednesday',
      'phone call with the council at 4:30 tomorrow',
      'measure up the ridge flashing at 88 Matakana Valley Road',
      'be in Whangarei at 2pm tomorrow and also be in Pukekohe at 2pm tomorrow',
    ];
    for (const text of inputs) {
      const { interpreted } = interpret(text);
      expect(interpreted.proposals.every((proposal) => proposal.blocked === false)).toBe(true);
      expect(interpreted.proposals.every((proposal) => !/\?$/.test(proposal.summary))).toBe(true);
    }
  });

  it('detects the roof inspection without inventing a person from its descriptor', () => {
    const fields = detectCaptureMeetingFields('roof inspection at 8am tomorrow, it will take 9 hours', { todayIso: TODAY });
    expect(fields).toMatchObject({
      meetingKind: 'inspection',
      meetingPerson: null,
      title: 'Roof Inspection',
      date: '2026-12-22',
      time: '08:00',
    });
  });
});
