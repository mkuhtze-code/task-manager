import { describe, expect, it } from 'vitest';
import { commitCaptureProposals, type CaptureCommitOverrides } from '@/lib/capture/commit';
import { interpretCapture } from '@/lib/capture/interpret';
import { resolveCaptureProposals } from '@/lib/capture/resolve';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { deriveDayObjectSegments, isDayAnchorWorkRow } from '@/lib/today/dayObject';

describe('Capture to Today placement handoff', () => {
  it('preserves reviewed day, clock, job and place through commit into a real period', async () => {
    const proposal: CaptureProposalItem = {
      proposalId: 'supplier-call',
      operation: 'create',
      summary: 'Call the supplier',
      surfaceDate: '2026-11-26',
      dueDate: null,
      intendedTime: '10:30',
      timeRole: 'act',
      estimateMins: 35,
      jobId: 'job-1',
      locationText: 'Mellons Bay',
      selected: true,
      status: 'pending',
    };
    let written: CaptureCommitOverrides | null = null;
    const result = await commitCaptureProposals({
      rawText: 'Call the supplier at 10:30 at Mellons Bay',
      proposals: [proposal],
      write: async (overrides) => {
        written = overrides;
        return 'task-1';
      },
    });

    expect(result.completed).toBe(true);
    expect(written).toMatchObject({
      surfaceDate: '2026-11-26',
      intendedTime: '10:30',
      jobId: 'job-1',
      locationText: 'Mellons Bay',
    });
    const saved = written as CaptureCommitOverrides;
    const segments = deriveDayObjectSegments([{
      task: {
        id: 'task-1',
        text: saved.text,
        intended_time: saved.intendedTime,
        surface_date: saved.surfaceDate,
        job_id: saved.jobId,
        location_text: saved.locationText,
        time_role: saved.timeRole,
        estimate_mins: saved.estimateMins,
      },
      remainingForThis: saved.estimateMins,
    }], [], 0, undefined, '2026-11-26');

    expect(segments.find((segment) => segment.id === 'morning')?.rows.map((row) => row.task.id)).toEqual(['task-1']);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });

  it('keeps a reviewed future-date proposal off the current Today board after commit', async () => {
    const proposal: CaptureProposalItem = {
      proposalId: 'future-task',
      operation: 'create',
      summary: 'Prepare the quote',
      surfaceDate: '2026-11-27',
      intendedTime: null,
      timeRole: 'act',
      estimateMins: 30,
      selected: true,
      status: 'pending',
    };
    let written: CaptureCommitOverrides | null = null;
    await commitCaptureProposals({
      rawText: 'Prepare the quote tomorrow',
      proposals: [proposal],
      write: async (overrides) => {
        written = overrides;
        return 'future-task-id';
      },
    });
    const saved = written as CaptureCommitOverrides;
    const segments = deriveDayObjectSegments([{
      task: { id: 'future-task-id', text: saved.text, intended_time: saved.intendedTime, surface_date: saved.surfaceDate },
      remainingForThis: saved.estimateMins,
    }], [], 0, undefined, '2026-11-26');
    expect(segments.flatMap((segment) => segment.rows)).toEqual([]);
  });
});

describe('Capture placement destinations after reviewed commit', () => {
  it('keeps untimed capture out of fake Flexible buckets until the day engine projects it', async () => {
    const proposals: CaptureProposalItem[] = [
      { proposalId: 'morning-edge', operation: 'create', summary: 'Call supplier', surfaceDate: '2026-11-26', intendedTime: '11:59', timeRole: 'act', estimateMins: 20, selected: true, status: 'pending' },
      { proposalId: 'midday-edge', operation: 'create', summary: 'Email Sarah', surfaceDate: '2026-11-26', intendedTime: '12:00', timeRole: 'act', estimateMins: 20, selected: true, status: 'pending' },
      { proposalId: 'afternoon-edge', operation: 'create', summary: 'Invoice James', surfaceDate: '2026-11-26', intendedTime: '15:00', timeRole: 'act', estimateMins: 20, selected: true, status: 'pending' },
      { proposalId: 'evening-edge', operation: 'create', summary: 'Call Ben', surfaceDate: '2026-11-26', intendedTime: '18:00', timeRole: 'act', estimateMins: 20, selected: true, status: 'pending' },
      { proposalId: 'all-day', operation: 'create', summary: 'Tools at Mellons Bay', surfaceDate: '2026-11-26', intendedTime: null, timeRole: 'event', estimateMins: 480, jobId: 'job-1', locationText: 'Mellons Bay', selected: true, status: 'pending' },
      { proposalId: 'flexible', operation: 'create', summary: 'Prepare site materials', surfaceDate: '2026-11-26', intendedTime: null, timeRole: 'act', estimateMins: 45, jobId: 'job-1', locationText: 'Mellons Bay', selected: true, status: 'pending' },
      { proposalId: 'needs-placement', operation: 'create', summary: 'Sort the paperwork', surfaceDate: '2026-11-26', intendedTime: null, timeRole: 'act', estimateMins: 30, selected: true, status: 'pending' },
    ];
    const writes: CaptureCommitOverrides[] = [];
    const committed = await commitCaptureProposals({
      rawText: 'A reviewed mixed day dump',
      proposals,
      write: async (overrides) => { writes.push(overrides); return 'task-' + writes.length; },
      createId: (() => { let id = 0; return () => 'id-' + (++id); })(),
    });
    expect(committed.completed).toBe(true);
    const rows = writes.map((saved, index) => ({
      task: {
        id: 'task-' + (index + 1), text: saved.text, intended_time: saved.intendedTime,
        surface_date: saved.surfaceDate, job_id: saved.jobId, location_text: saved.locationText,
        time_role: saved.timeRole, estimate_mins: saved.estimateMins,
      },
      remainingForThis: saved.estimateMins,
    }));
    const dayAnchors = rows.filter(isDayAnchorWorkRow);
    const schedulableRows = rows.filter((row) => !isDayAnchorWorkRow(row));
    const segments = deriveDayObjectSegments(schedulableRows, [], 0, undefined, '2026-11-26');
    const ids = (id: string) => segments.find((segment) => segment.id === id)?.rows.map((row) => row.task.id) ?? [];
    expect(dayAnchors.map((row) => row.task.id)).toEqual(['task-5']);
    expect(ids('morning')).toContain('task-1');
    expect(ids('midday')).toContain('task-2');
    expect(ids('afternoon')).toContain('task-3');
    expect(ids('evening')).toContain('task-4');
    expect(segments.some((segment) => segment.id === 'flexible')).toBe(false);
    // This handoff test intentionally omits the live day plan. Without an
    // engine projection, neither job/place metadata nor an arbitrary fallback
    // period is allowed to pretend that the task has been placed.
    expect(ids('unplaced')).toContain('task-6');
    expect(ids('unplaced')).toContain('task-7');
  });
});

describe('Full dump compiler → C4 → reviewed commit → Today', () => {
  it('keeps an all-day work anchor and a separate timed action on their correct Today homes', async () => {
    const rawText = "I'm on the tools all day today at Mellons Bay job. Call Jordan today 2pm.";
    const interpreted = interpretCapture({
      text: rawText, source: 'text', todayIso: '2026-11-26', lexicon: ['Mellons Bay'],
    });
    const resolved = resolveCaptureProposals({
      rawText, proposals: interpreted.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay' }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay' }],
      },
    });
    expect(resolved.some((proposal) => proposal.legacyFields?.situationalDayAnchor === true && proposal.jobId === 'job-mellons' && proposal.locationText === 'Mellons Bay')).toBe(true);
    const reviewed = resolved.map((proposal) => ({ ...proposal, selected: true, status: 'pending' as const }));
    const writes: CaptureCommitOverrides[] = [];
    const committed = await commitCaptureProposals({
      rawText, proposals: reviewed,
      write: async (overrides) => { writes.push(overrides); return 'task-' + writes.length; },
      createId: (() => { let id = 0; return () => 'compiler-' + (++id); })(),
    });
    expect(committed.completed).toBe(true);
    const allDayWrite = writes.find((write) => write.timeRole === 'event');
    const timedWrite = writes.find((write) => write.text.includes('Call Jordan'));
    expect(allDayWrite).toMatchObject({ surfaceDate: '2026-11-26', jobId: 'job-mellons', locationText: 'Mellons Bay', estimateMins: 480 });
    expect(timedWrite).toMatchObject({ intendedTime: '14:00' });
    const rows = writes.map((saved, index) => ({
      task: {
        id: 'task-' + (index + 1), text: saved.text, intended_time: saved.intendedTime,
        surface_date: saved.surfaceDate, job_id: saved.jobId, location_text: saved.locationText,
        time_role: saved.timeRole, estimate_mins: saved.estimateMins,
      },
      remainingForThis: saved.estimateMins,
    }));
    const dayAnchors = rows.filter(isDayAnchorWorkRow);
    const segments = deriveDayObjectSegments(rows.filter((row) => !isDayAnchorWorkRow(row)), [], 0, undefined, '2026-11-26');
    expect(dayAnchors).toHaveLength(1);
    expect(segments.find((segment) => segment.id === 'midday')?.rows.map((row) => row.task.text)).toContain(timedWrite?.text);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });
});
