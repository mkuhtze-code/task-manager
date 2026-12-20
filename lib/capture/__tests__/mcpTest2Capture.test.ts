import { describe, expect, it } from 'vitest';
import { interpretServerCapture, type ServerCaptureContext } from '../serverCapture';
import { resolveCaptureProposals, type CaptureGraphContext } from '../resolve';
import { commitCaptureProposals } from '../commit';
import { interpretCapture } from '../interpret';

const TODAY = '2026-12-20';

function context(graph: Partial<CaptureGraphContext> = {}): ServerCaptureContext {
  return {
    graph: { tasks: [], jobs: [], places: [], ...graph },
    acceptedCorrections: [],
    learnedEvidence: [],
  };
}

describe('MCP test 2 capture regressions', () => {
  it('D1: keeps a labelled sentence as a new task and never merges it into an unrelated task', () => {
    const graph: CaptureGraphContext = {
      tasks: [{
        id: 'de0341c0-0000-4000-8000-000000000001',
        text: "Confirm he's ready.",
        status: 'pending',
        jobId: null,
      }],
      jobs: [{ id: 'job-henderson', name: 'MCP-TEST-DEC20 Henderson' }],
      places: [],
    };
    const before = JSON.parse(JSON.stringify(graph.tasks[0]));
    const interpreted = interpretServerCapture({
      text: 'MCP-TEST-DEC20 Henderson - Speak to the builder first, confirm ready.',
      userId: 'u',
      todayIso: TODAY,
      context: context(graph),
    });
    const resolved = resolveCaptureProposals({
      rawText: 'MCP-TEST-DEC20 Henderson - Speak to the builder first, confirm ready.',
      proposals: interpreted.proposals,
      context: graph,
    });
    expect(resolved).toHaveLength(1);
    expect(resolved[0].operation).toBe('create');
    expect(resolved[0].existingTaskId ?? null).toBeNull();
    expect(resolved[0].jobId).toBe('job-henderson');
    expect(resolved[0].possibleMatch).toMatchObject({
      taskId: 'de0341c0-0000-4000-8000-000000000001',
      text: "Confirm he's ready.",
    });
    // The existing record is untouched.
    expect(graph.tasks[0]).toEqual(before);
  });

  it('D1: does not trust a prefilled existingTaskId for unrelated text and different job', () => {
    const graph: CaptureGraphContext = {
      tasks: [{
        id: 'de0341c0-0000-4000-8000-000000000001',
        text: "Confirm he's ready.",
        status: 'pending',
        jobId: 'job-old',
      }],
      jobs: [{ id: 'job-old', name: 'Old Job' }, { id: 'job-new', name: 'New Job' }],
      places: [],
    };
    const [resolved] = resolveCaptureProposals({
      rawText: 'New Job - Speak to the builder first, confirm ready.',
      proposals: [{
        proposalId: 'p1',
        operation: 'update',
        summary: 'Confirm ready.',
        sourceText: 'New Job - Speak to the builder first, confirm ready.',
        existingTaskId: 'de0341c0-0000-4000-8000-000000000001',
        jobId: 'job-new',
        blocked: false,
      }],
      context: graph,
    });
    expect(resolved.operation).toBe('create');
    expect(resolved.existingTaskId ?? null).toBeNull();
    expect(resolved.possibleMatch?.taskId).toBe('de0341c0-0000-4000-8000-000000000001');
  });

  it('D3: keeps "Meeting at 10:30, 45 min." as one meeting proposal with time and duration', () => {
    const result = interpretServerCapture({
      text: 'Meeting at 10:30, 45 min.',
      userId: 'u',
      todayIso: TODAY,
      context: context(),
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: 'Meeting',
      sourceText: 'Meeting at 10:30, 45 min.',
      meetingKind: 'meeting',
      intendedTime: '10:30',
      estimateMins: 45,
      timeRole: 'event',
    });
  });

  it('D3: keeps the meeting, prohibition and uncovered sentences explicit in one dump', () => {
    const text = "Visit Henderson tomorrow. Meeting at 10:30, 45 min. Don't book roofing. Heading north for the holidays.";
    const result = interpretServerCapture({ text, userId: 'u', todayIso: TODAY, context: context() });
    const meetings = result.proposals.filter((proposal) => proposal.meetingKind === 'meeting');
    expect(meetings).toHaveLength(1);
    expect(meetings[0]).toMatchObject({ intendedTime: '10:30', estimateMins: 45 });
    expect(result.proposals.some((proposal) => proposal.summary === "Don't book roofing")).toBe(true);
    expect(result.ignored).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceText: 'Heading north for the holidays.', reason: expect.any(String) }),
    ]));
  });

  it('D3: every sentence in a dump ends as a proposal or explicit ignored item', () => {
    const text = 'Call Ben tomorrow. Heading north for the holidays.';
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    expect(result.proposals.some((proposal) => /call Ben/i.test(proposal.summary))).toBe(true);
    const covered = new Set([
      ...result.proposals.map((proposal) => (proposal.sourceText ?? proposal.summary).toLowerCase()),
      ...(result.ignored ?? []).map((item) => item.sourceText.toLowerCase()),
    ]);
    expect(covered.has('call ben tomorrow.')).toBe(true);
    expect(covered.has('heading north for the holidays.')).toBe(true);
  });

  it('D4: "sometime tomorrow afternoon" keeps the date and invents no fixed clock', () => {
    const result = interpretServerCapture({
      text: 'Finish CRM changes sometime tomorrow afternoon.',
      userId: 'u',
      todayIso: TODAY,
      context: context(),
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: 'Finish CRM changes',
      dueDate: '2026-12-21',
      intendedTime: null,
    });
    const definite = interpretServerCapture({
      text: 'Finish CRM changes tomorrow afternoon.',
      userId: 'u',
      todayIso: TODAY,
      context: context(),
    });
    expect(definite.proposals[0].intendedTime).toBe('15:00');
    expect(definite.proposals[0].dueDate).toBe('2026-12-21');
  });

  it('D5: keeps a long action title instead of truncating at 80 characters', () => {
    const text = 'Get supplier price for roofing materials from the Henderson supplier including the flashing and ridge capping before Friday.';
    const result = interpretServerCapture({ text, userId: 'u', todayIso: TODAY, context: context() });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary).toBe(
      'Get supplier price for roofing materials from the Henderson supplier including the flashing and ridge capping',
    );
    expect(result.proposals[0].summary.length).toBeGreaterThan(80);
    expect(result.proposals[0].dueDate).toBe('2026-12-25');
  });

  it('D6 capture side: keeps "Don\'t book roofing." as a conditional constraint and commits it honestly', async () => {
    const result = interpretServerCapture({
      text: "Don't book roofing.",
      userId: 'u',
      todayIso: TODAY,
      context: context(),
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: "Don't book roofing",
      timeRole: 'conditional',
      triggerCondition: "Don't book roofing",
      dueDate: null,
      surfaceDate: null,
      intendedTime: null,
      legacyFields: expect.objectContaining({ kind: 'prohibition', prohibition: true }),
    });
    const written: Array<Record<string, unknown>> = [];
    const committed = await commitCaptureProposals({
      rawText: "Don't book roofing.",
      proposals: result.proposals,
      write: (overrides) => { written.push(overrides as unknown as Record<string, unknown>); return 'task-prohibition'; },
    });
    expect(committed.completed).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      text: "Don't book roofing",
      timeRole: 'conditional',
      triggerCondition: "Don't book roofing",
      surfaceDate: null,
      dueDate: null,
      info: 'Constraint: Don\'t book roofing',
    });
  });
});
