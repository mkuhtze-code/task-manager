import { describe, expect, it } from 'vitest';
import { interpretCapture } from '@/lib/capture/interpret';
import { resolveCaptureProposals } from '@/lib/capture/resolve';
import { enrichCaptureInterpretation } from '@/lib/capture/enrich';
import { commitCaptureProposals, type CaptureCommitOverrides } from '@/lib/capture/commit';
import type { Task } from '@/lib/taskTypes';
import { buildClusters } from '@/lib/taskIntelligence';
import { captureGeminiSuggestions, decideCaptureGeminiSuggestion } from '@/lib/capture/proposal';
import { deriveDayObjectSegments, isDayAnchorWorkRow } from '@/lib/today/dayObject';
import { deriveTodayCapacity, sumRemainingTaskDemand } from '@/lib/today/dayCapacity';
import { buildRealityPrefillMaps, tasksForRealityCheck } from '@/lib/realityCapture';
import { deriveTodayDayPresentation } from '@/lib/today/dayPresentation';
import { deriveTodayCapacityProgress } from '@/lib/todayCapacityPresentation';

const TODAY = '2026-11-26';
const RAW_DUMP = "I'm on the tools all day today at Mellons Bay. Call Jordan today 9am. Email Sarah today 12pm. Invoice James today 3pm. Check the van stock at Mellons Bay.";

describe('Dokkit full day intelligence loop', () => {
  it('carries one hard multi-act dump through review, commit, Today, capacity and Reality Check', async () => {
    // DUMP → deterministic compile → C4 graph grounding.
    const deterministic = interpretCapture({
      text: RAW_DUMP,
      source: 'text',
      todayIso: TODAY,
      lexicon: ['Mellons Bay'],
    });
    const grounded = resolveCaptureProposals({
      rawText: RAW_DUMP,
      proposals: deterministic.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay', aliases: ['MBay'] }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay', keywords: ['MBay'] }],
      },
    });
    const anchor = grounded.find((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    const timed = grounded.find((proposal) => /Jordan/i.test(proposal.summary));
    const flexible = grounded.find((proposal) => /van stock/i.test(proposal.summary));
    const nonAnchorProposals = grounded.filter((proposal) => proposal.proposalId !== anchor?.proposalId);
    expect(anchor).toMatchObject({ timeRole: 'event', jobId: 'job-mellons', locationText: 'Mellons Bay' });
    expect(timed).toBeDefined();
    expect(flexible).toMatchObject({ jobId: 'job-mellons', locationText: 'Mellons Bay' });
    expect(nonAnchorProposals).toHaveLength(4);
    expect(grounded.length).toBeGreaterThanOrEqual(5);

    // Gemini may improve an existing title, but cannot replace C4 or create acts.
    const enriched = enrichCaptureInterpretation({
      interpretation: { ...deterministic, proposals: grounded },
      graph: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay', aliases: ['MBay'] }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay', keywords: ['MBay'] }],
      },
      rawText: RAW_DUMP,
      suggestions: {
        titleRevisions: timed ? [{ proposalId: timed.proposalId, summary: 'Call Jordan today about the work' }] : [],
        estimateSuggestions: nonAnchorProposals.map((proposal) => ({ proposalId: proposal.proposalId, estimateMins: 45, confidence: 0.91 })),
        jobSuggestions: anchor ? [{ proposalId: anchor.proposalId, jobId: 'invented-job', confidence: 0.99 }] : [],
        additionalProposals: [{ summary: 'Buy a new laptop', sourceText: 'Buy a new laptop' }],
      },
    });
    expect(enriched.proposals).toHaveLength(grounded.length);
    expect(enriched.proposals.find((proposal) => proposal.proposalId === anchor?.proposalId)?.jobId).toBe('job-mellons');
    const stagedTimed = enriched.proposals.find((proposal) => proposal.proposalId === timed?.proposalId);
    expect(stagedTimed).toMatchObject({
      estimateMins: null,
      legacyFields: { geminiSuggested: true },
    });
    expect(captureGeminiSuggestions(stagedTimed!)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'summary', suggestedValue: 'Call Jordan today about the work', status: 'pending' }),
      expect.objectContaining({ field: 'estimateMins', suggestedValue: 45, status: 'pending' }),
    ]));

    // REVIEW → the human explicitly accepts the optional advice, then selects the complete proposal set.
    const reviewed = enriched.proposals.map((proposal) => {
      const accepted = captureGeminiSuggestions(proposal)
        .filter((suggestion) => suggestion.status === 'pending')
        .reduce((current, suggestion) => decideCaptureGeminiSuggestion(current, suggestion.field, 'accept'), proposal);
      return { ...accepted, selected: true, status: 'pending' as const };
    });
    const writes: CaptureCommitOverrides[] = [];
    const meetings: unknown[] = [];
    const committed = await commitCaptureProposals({
      rawText: RAW_DUMP,
      proposals: reviewed,
      write: async (overrides) => {
        writes.push(overrides);
        return 'task-' + writes.length;
      },
      createMeeting: async (meeting) => { meetings.push(meeting); return 'meeting-1'; },
      createId: (() => { let next = 0; return () => 'loop-' + (++next); })(),
    });
    expect(committed.completed).toBe(true);
    expect(meetings).toEqual([expect.objectContaining({ text: 'Call Jordan today about the work', kind: 'call', person: 'Jordan', date: TODAY, time: '09:00' })]);
    expect(writes).toHaveLength(grounded.length - 1);
    expect(writes.find((write) => write.timeRole === 'event')).toMatchObject({
      surfaceDate: TODAY,
      jobId: 'job-mellons',
      locationText: 'Mellons Bay',
      estimateMins: 480,
    });

    // COMMIT → Today task projection and correct homes (day anchor + timed period).
    const tasks = writes.map((write, index) => ({
      id: 'task-' + (index + 1),
      text: write.text,
      status: 'pending',
      surface_date: write.surfaceDate,
      due_date: write.dueDate,
      intended_time: write.intendedTime,
      time_role: write.timeRole,
      estimate_mins: write.estimateMins,
      logged_mins: 0,
      job_id: write.jobId,
      location_text: write.locationText,
    })) as unknown as Task[];
    const rows = tasks.map((task) => ({ task, remainingForThis: task.estimate_mins }));
    const dayAnchors = rows.filter(isDayAnchorWorkRow);
    const segments = deriveDayObjectSegments(
      rows.filter((row) => !isDayAnchorWorkRow(row)),
      [],
      0,
      undefined,
      TODAY,
    );
    const anchorWriteIndex = writes.findIndex((write) => write.timeRole === 'event');
    const middayWriteIndex = writes.findIndex((write) => write.intendedTime === '12:00');
    const afternoonWriteIndex = writes.findIndex((write) => write.intendedTime === '15:00');
    const flexibleWriteIndex = writes.findIndex((write) => /van stock/i.test(write.text) && !write.intendedTime);
    expect(anchorWriteIndex).toBeGreaterThanOrEqual(0);
    expect([middayWriteIndex, afternoonWriteIndex, flexibleWriteIndex].every((index) => index >= 0)).toBe(true);
    expect(writes.some((write) => write.intendedTime === '09:00')).toBe(false);
    expect(writes[flexibleWriteIndex]).toMatchObject({ jobId: 'job-mellons', locationText: 'Mellons Bay' });
    expect(dayAnchors.map((row) => row.task.id)).toEqual(['task-' + (anchorWriteIndex + 1)]);
    const periodTaskIds = (periodId: string) => segments.find((segment) => segment.id === periodId)?.rows.map((row) => row.task.id) ?? [];
    expect(periodTaskIds('morning')).toEqual([]);
    expect(periodTaskIds('midday')).toContain('task-' + (middayWriteIndex + 1));
    expect(periodTaskIds('afternoon')).toContain('task-' + (afternoonWriteIndex + 1));
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((row) => row.task.id)).toContain('task-' + (flexibleWriteIndex + 1));
    expect(segments.some((segment) => segment.id === 'flexible')).toBe(false);

    // CAPACITY → use the same Today capacity source and evidence-aware demand seam.
    const now = new Date(2026, 10, 26, 8, 0, 0);
    const capacity = deriveTodayCapacity({
      tasks,
      meetings: [],
      calendarEvents: [],
      now,
      workDays: [1, 2, 3, 4, 5],
      workStart: '08:00',
      workEnd: '16:00',
    });
    expect(capacity.visibleTasks.map((task) => task.id)).toEqual(tasks.map((task) => task.id));
    const committedTaskDemand = sumRemainingTaskDemand(capacity.visibleTasks, (task) => task.estimate_mins);
    const remainingWorkMins = capacity.availability.blockedMinutes + capacity.untimedManualMins + committedTaskDemand;
    expect(committedTaskDemand).toBe(615);
    expect(remainingWorkMins).toBeGreaterThan(capacity.minutesLeftToday);
    expect(capacity.minutesLeftToday).toBe(480);

    // The exact day-depth and capacity-progress selectors consumed by TodayHeader.
    const day = deriveTodayDayPresentation({
      ordered: capacity.visibleTasks,
      history: [],
      clusters: buildClusters([]),
      now,
      isWorkDay: true,
      overloaded: remainingWorkMins > capacity.minutesLeftToday,
      remainingTaskMins: committedTaskDemand,
      plannedTaskMins: committedTaskDemand,
      liveDayFitsIds: tasks.map((task) => task.id),
      openVisible: capacity.visibleTasks,
      usableMins: capacity.minutesLeftToday,
      remainingWorkMins,
      fixedMins: capacity.availability.blockedMinutes + capacity.untimedManualMins,
      minutesLeftToday: capacity.minutesLeftToday,
      routeDriveMins: 0,
      travelMins: 0,
      activeCommitments: [],
      workStartMinutes: 480,
      workEndMinutes: 960,
    });
    expect(day.dayDepth).toMatchObject({ plannedTaskMins: 615, committedMins: 615, usableMins: 480 });
    const dial = deriveTodayCapacityProgress({
      usableMins: day.dayDepth.usableMins,
      plannedTaskMins: day.dayDepth.plannedTaskMins,
      fixedMins: day.dayDepth.fixedMins,
      travelMins: day.dayDepth.travelMins,
      committedMins: day.dayDepth.committedMins,
    });
    expect(dial).toMatchObject({ committedMins: 615, usableMins: 480, progress01: 1 });

    // CLOSE → Reality Check receives those same committed task identities.
    const closeout = tasksForRealityCheck(capacity.visibleTasks, TODAY);
    expect(closeout.map((task) => task.id)).toEqual(tasks.map((task) => task.id));
    const prefill = buildRealityPrefillMaps(closeout);
    expect(Object.keys(prefill.outcomes).sort()).toEqual(tasks.map((task) => task.id).sort());
    expect(Object.values(prefill.outcomes)).toEqual(['carried', 'carried', 'carried', 'carried']);
  });
});
