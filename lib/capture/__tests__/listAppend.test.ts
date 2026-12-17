import { describe, expect, it, vi } from 'vitest';
import {
  applyListAppendAttachment,
  findListAppendAttachment,
  listAppendCandidates,
  matchListAppendParent,
  normalizeListName,
  parseListAppendWording,
} from '../listAppend';
import { commitCaptureProposals } from '../commit';
import { interpretCapture } from '../interpret';

const ARCHTECH = { id: 'task-archtech', name: 'Archtech' };
const CANDIDATES = [
  ARCHTECH,
  { id: 'task-henderson', name: 'Henderson 2451' },
  { id: 'task-shopping', name: 'Shopping list' },
];

describe('list append wording', () => {
  it('reads add X to Y list and its close wordings', () => {
    expect(parseListAppendWording('Add Ryobi drill to Archtech list')).toEqual({
      item: 'Ryobi drill',
      target: 'Archtech',
    });
    expect(parseListAppendWording('put Ryobi drill on Archtech list')).toEqual({
      item: 'Ryobi drill',
      target: 'Archtech',
    });
    expect(parseListAppendWording('add Ryobi drill to Archtech')).toEqual({
      item: 'Ryobi drill',
      target: 'Archtech',
    });
    expect(parseListAppendWording('Ryobi drill to Archtech list')).toEqual({
      item: 'Ryobi drill',
      target: 'Archtech',
    });
    expect(parseListAppendWording('put the Ryobi drill on my Archtech list.')).toEqual({
      item: 'Ryobi drill',
      target: 'Archtech',
    });
  });

  it('ignores case and common list endings when matching a task or list name', () => {
    expect(normalizeListName('Archtech List')).toBe('archtech');
    expect(normalizeListName('  archtech  ')).toBe('archtech');
    expect(matchListAppendParent('archtech', CANDIDATES)).toEqual(ARCHTECH);
    expect(matchListAppendParent('ARCHTECH LIST', CANDIDATES)).toEqual(ARCHTECH);
    expect(matchListAppendParent('shopping', CANDIDATES)).toEqual({
      id: 'task-shopping',
      name: 'Shopping list',
    });
  });

  it('does not match when no task or list has that name', () => {
    expect(matchListAppendParent('Bunnings', CANDIDATES)).toBeNull();
    expect(findListAppendAttachment('Add Ryobi drill to Bunnings list', CANDIDATES)).toBeNull();
  });

  it('does not guess when two tasks share the name', () => {
    const duplicates = [
      { id: 'a', name: 'Archtech' },
      { id: 'b', name: 'Archtech list' },
    ];
    // The explicit list wins over the plain task.
    expect(matchListAppendParent('Archtech', duplicates)).toEqual({ id: 'b', name: 'Archtech list' });
    const ambiguous = [
      { id: 'a', name: 'Archtech' },
      { id: 'b', name: 'Archtech' },
    ];
    expect(matchListAppendParent('Archtech', ambiguous)).toBeNull();
  });
});

describe('applyListAppendAttachment', () => {
  it('turns "Add Ryobi drill to Archtech list" into a subtask card of Archtech', () => {
    const line = 'Add Ryobi drill to Archtech list';
    const normal = interpretCapture({ text: line, source: 'text', todayIso: '2026-12-16' });
    // Before the match the line is one context event card with the whole sentence.
    expect(normal.proposals.map((proposal) => proposal.summary)).toEqual([line]);

    const attached = applyListAppendAttachment({
      text: line,
      proposals: normal.proposals,
      candidates: listAppendCandidates([{ id: 'task-archtech', text: 'Archtech' }]),
    });
    expect(attached).toHaveLength(1);
    expect(attached[0].summary).toBe('Ryobi drill');
    expect(attached[0].subtaskParentTaskId).toBe('task-archtech');
    expect(attached[0].subtaskParentName).toBe('Archtech');
    expect(attached[0].timeRole).toBe('act');
    expect(attached[0].blocked).toBe(false);
    expect(attached[0].reason).toBe('append_to_list_parent');
    expect(attached[0].sourceText).toBe(line);
  });

  it('keeps the current behaviour when no task or list matches', () => {
    const line = 'Add Ryobi drill to Bunnings list';
    const normal = interpretCapture({ text: line, source: 'text', todayIso: '2026-12-16' });
    const result = applyListAppendAttachment({
      text: line,
      proposals: normal.proposals,
      candidates: CANDIDATES,
    });
    expect(result).toBe(normal.proposals);
  });

  it('leaves ordinary capture lines alone', () => {
    const line = 'Call Ben about the Archtech quote';
    const normal = interpretCapture({ text: line, source: 'text', todayIso: '2026-12-16' });
    const result = applyListAppendAttachment({
      text: line,
      proposals: normal.proposals,
      candidates: CANDIDATES,
    });
    expect(result).toBe(normal.proposals);
  });
});

describe('commit a matched subtask', () => {
  const baseProposal = applyListAppendAttachment({
    text: 'Add Ryobi drill to Archtech list',
    proposals: interpretCapture({
      text: 'Add Ryobi drill to Archtech list',
      source: 'text',
      todayIso: '2026-12-16',
    }).proposals,
    candidates: [ARCHTECH],
  });

  it('appends the subtask to the parent task and creates no new task', async () => {
    const appendSubtask = vi.fn(async () => 1);
    const write = vi.fn(async () => 'new-task-id');
    const result = await commitCaptureProposals({
      rawText: 'Add Ryobi drill to Archtech list',
      proposals: baseProposal,
      write,
      appendSubtask,
    });
    expect(appendSubtask).toHaveBeenCalledWith('task-archtech', 'Ryobi drill');
    expect(write).not.toHaveBeenCalled();
    expect(result.completed).toBe(true);
    expect(result.proposals[0].status).toBe('created');
    expect(result.proposals[0].createdTaskId).toBe('task-archtech');
  });

  it('marks the card failed and retryable when the subtask write fails', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Add Ryobi drill to Archtech list',
      proposals: baseProposal,
      write: vi.fn(async () => 'new-task-id'),
      appendSubtask: vi.fn(async () => 0),
    });
    expect(result.completed).toBe(false);
    expect(result.results[0].status).toBe('failed');
    expect(result.proposals[0].status).toBe('failed');
    expect(result.proposals[0].error).toContain('Archtech');
  });
});
