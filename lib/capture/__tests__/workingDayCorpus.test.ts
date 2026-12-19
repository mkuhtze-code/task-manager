import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals, type CaptureGraphContext } from '../resolve';
import {
  commitCaptureProposals,
  type CaptureCommitOverrides,
  type CaptureMeetingCreate,
  type CaptureWaitCreate,
} from '../commit';
import type { CaptureProposalItem } from '../proposal';

/**
 * Owner working-day corpus, 20 December 2026 in New Zealand (Sunday).
 * "Tomorrow" is Monday 21 December 2026. The whole day dump runs through the
 * real interpretation, resolution and commit path (only the writers are stubs),
 * so segmentation, date, meeting, waiting, travel and existing-task failures
 * cannot come back through unit parsers alone.
 */
const TODAY_NZ = '2026-12-20';
const TOMORROW_NZ = '2026-12-21';

const BATCH_1 =
  "Tomorrow I need to call James about the Henderson quote, finish the materials order for the Albany job, and get back to Sarah about the kitchen measurements. I've got a meeting with the client at 11am in Ellerslie, should take about an hour. I also need to pick up some materials from the supplier before heading to the job site.";

const BATCH_2 =
  "Actually, the Albany materials order needs to happen before I go to the site. James said he would send through the revised measurements today, so I can't finalise his quote until those arrive. Sarah is waiting on me, so I should get that done first. Also, I need to allow about 40 minutes to get to Ellerslie.";

const CONTEXT: CaptureGraphContext = {
  tasks: [
    {
      id: 'task-albany',
      text: 'Finish the materials order for the Albany job',
      status: 'pending',
      jobId: 'job-albany',
      surfaceDate: null,
      dueDate: null,
    },
  ],
  jobs: [
    { id: 'job-albany', name: 'Albany' },
    { id: 'job-henderson', name: 'Henderson', client: 'James' },
  ],
  places: [],
};

function interpretAndResolve(text: string): CaptureProposalItem[] {
  const interpreted = interpretCapture({ text, source: 'text', todayIso: TODAY_NZ });
  return resolveCaptureProposals({
    rawText: text,
    proposals: interpreted.proposals,
    context: CONTEXT,
  });
}

type RecordedWrite = { overrides: CaptureCommitOverrides; taskId: string };

async function commitWithSpies(proposals: CaptureProposalItem[], rawText: string) {
  const writes: RecordedWrite[] = [];
  const meetings: CaptureMeetingCreate[] = [];
  const waits: CaptureWaitCreate[] = [];
  const result = await commitCaptureProposals({
    rawText,
    proposals,
    context: { supportsUpdates: true, defaultEstimateMins: 0 },
    write: async (overrides) => {
      const taskId = `task-work-${writes.length + 1}`;
      writes.push({ overrides, taskId });
      return taskId;
    },
    createMeeting: async (meeting) => {
      meetings.push(meeting);
      return `meeting-work-${meetings.length}`;
    },
    createWait: async (wait) => {
      waits.push(wait);
      return `wait-work-${waits.length}`;
    },
  });
  return { result, writes, meetings, waits };
}

describe('working-day corpus — 20 December 2026, New Zealand', () => {
  it('Batch 1: makes one complete, deduplicated review set with tomorrow populated', () => {
    const resolved = interpretAndResolve(BATCH_1);
    expect(resolved).toHaveLength(5);
    expect(resolved.filter((proposal) => /call James/i.test(proposal.summary))).toHaveLength(1);
    expect(resolved.some((proposal) => /^work$/i.test(proposal.summary.trim()))).toBe(false);
    expect(resolved.every((proposal) => !proposal.blocked)).toBe(true);

    // Tomorrow's date is populated from the leading day anchor, not left blank.
    for (const proposal of resolved) {
      expect(proposal.surfaceDate ?? proposal.dueDate).toBe(TOMORROW_NZ);
      expect(proposal.legacyFields?.trace).toMatchObject({
        sourceSpan: expect.any(String),
        interpretationReason: expect.any(String),
        interpretationPath: expect.any(String),
      });
    }

    const callJames = resolved.find((proposal) => /call James/i.test(proposal.summary))!;
    expect(callJames).toMatchObject({
      jobId: 'job-henderson',
      meetingKind: 'call',
      meetingPerson: 'James',
      timeRole: 'act',
    });

    const materials = resolved.find((proposal) => /materials order for the Albany job/i.test(proposal.summary))!;
    expect(materials).toMatchObject({
      jobId: 'job-albany',
      existingTaskId: 'task-albany',
    });

    const sarah = resolved.find((proposal) => /Sarah/i.test(proposal.summary))!;
    expect(sarah.jobId ?? null).toBeNull();
    expect(sarah.estimateMins ?? null).toBeNull();

    const supplier = resolved.find((proposal) => /supplier/i.test(proposal.summary))!;
    expect(supplier.locationText).toMatch(/supplier/i);

    const meeting = resolved.find((proposal) => /meeting/i.test(proposal.summary))!;
    expect(meeting).toMatchObject({
      summary: 'Client meeting',
      intendedTime: '11:00',
      estimateMins: 60,
      locationText: 'Ellerslie',
      timeRole: 'event',
      meetingKind: 'meeting',
    });
    expect(meeting.surfaceDate ?? meeting.dueDate).toBe(TOMORROW_NZ);
    expect(meeting.legacyFields?.trace).toMatchObject({
      resolved: expect.objectContaining({
        locationText: 'Ellerslie',
        estimateMins: 60,
      }),
    });
  });

  it('Batch 1: commits the meeting, task links and populated fields through the shared writer', async () => {
    const resolved = interpretAndResolve(BATCH_1);
    const { result, writes, meetings, waits } = await commitWithSpies(resolved, BATCH_1);

    expect(result.completed).toBe(true);
    expect(result.proposals.every((proposal) => proposal.status === 'created')).toBe(true);
    expect(waits).toHaveLength(0);
    // The call and fixed client meeting use the meeting writer; ordinary tasks
    // still use the task writer.
    expect(meetings).toHaveLength(2);
    expect(meetings.find((meeting) => meeting.kind === 'call')).toMatchObject({
      text: 'Call James',
      date: TOMORROW_NZ,
      person: 'James',
      jobId: 'job-henderson',
    });
    expect(meetings.find((meeting) => meeting.kind === 'meeting')).toMatchObject({
      text: 'Client meeting',
      kind: 'meeting',
      date: TOMORROW_NZ,
      time: '11:00',
      locationText: 'Ellerslie',
      estimateMins: 60,
      person: 'client',
    });

    const materialsWrite = writes.find((entry) => /materials order for the Albany job/i.test(entry.overrides.text))!;
    expect(materialsWrite.overrides).toMatchObject({
      jobId: 'job-albany',
      updateTaskId: 'task-albany',
      dueDate: TOMORROW_NZ,
    });

    const supplierWrite = writes.find((entry) => /supplier/i.test(entry.overrides.text))!;
    expect(supplierWrite.overrides.locationText).toMatch(/supplier/i);
    expect(supplierWrite.overrides.dueDate).toBe(TOMORROW_NZ);

    const sarahWrite = writes.find((entry) => /Sarah/i.test(entry.overrides.text))!;
    expect(sarahWrite.overrides.estimateMins).toBe(0);
    expect(sarahWrite.overrides.jobId ?? null).toBeNull();
  });

  it('Batch 2: keeps waiting dependency, clean durations, planned site visit, travel and Albany match', () => {
    const resolved = interpretAndResolve(BATCH_2);

    const order = resolved.find((proposal) => /Albany materials order/i.test(proposal.summary + ' ' + (proposal.sourceText ?? '')))!;
    expect(order).toMatchObject({
      jobId: 'job-albany',
      existingTaskId: 'task-albany',
    });

    const site = resolved.find((proposal) => /go to the site/i.test(proposal.summary))!;
    expect(site).toMatchObject({ timeRole: 'event', locationText: 'site' });
    expect(site.surfaceDate ?? null).toBeNull();
    expect(site.dueDate ?? null).toBeNull();
    expect(site.intendedTime ?? null).toBeNull();

    const sarah = resolved.find((proposal) => /Sarah/i.test(proposal.summary))!;
    expect(sarah).toMatchObject({ summary: 'Get back to Sarah' });
    expect(sarah.estimateMins ?? null).toBeNull();
    expect(sarah.jobId ?? null).toBeNull();

    const travel = resolved.find((proposal) => /Travel to Ellerslie/i.test(proposal.summary))!;
    expect(travel).toMatchObject({
      locationText: 'Ellerslie',
      estimateMins: 40,
      requiresVisit: true,
      reason: 'travel_requirement',
      travelRequirement: {
        destination: 'Ellerslie',
        durationMins: 40,
        requiresVisit: true,
        evidence: expect.any(String),
      },
      legacyFields: {
        kind: 'travel',
        trace: expect.objectContaining({
          resolved: expect.objectContaining({
            locationText: 'Ellerslie',
            estimateMins: 40,
          }),
        }),
      },
    });
    expect(travel.surfaceDate ?? travel.dueDate ?? null).toBeNull();

    const quote = resolved.find((proposal) => /Finalise James's quote/i.test(proposal.summary))!;
    expect(quote).toMatchObject({
      jobId: 'job-henderson',
      reason: 'waiting_information',
      legacyFields: {
        kind: 'action',
        waitingFor: expect.objectContaining({
          person: 'James',
          information: expect.stringMatching(/revised measurements/i),
        }),
      },
    });

    const wait = resolved.find((proposal) => proposal.waiting)!.waiting!;
    expect(wait).toMatchObject({
      kind: 'quote',
      waitingOn: 'James',
      title: expect.stringMatching(/revised measurements/i),
      blocksProposalId: quote.proposalId,
      blocksSummary: "Finalise James's quote",
      sinceDate: TODAY_NZ,
      followUpDefault: 'message',
      forInformation: expect.stringMatching(/revised measurements/i),
    });
    expect(wait.blocksProposalId).toBe(quote.proposalId);
  });

  it('Batch 2: commits the quote task then the blocking waiting_items record against that task', async () => {
    const resolved = interpretAndResolve(BATCH_2);
    const { result, writes, waits } = await commitWithSpies(resolved, BATCH_2);

    expect(result.completed).toBe(true);
    expect(waits).toHaveLength(1);
    const quoteWrite = writes.find((entry) => /Finalise James's quote/i.test(entry.overrides.text))!;
    expect(quoteWrite.overrides).toMatchObject({
      jobId: 'job-henderson',
      text: "Finalise James's quote",
    });
    expect(waits[0]).toMatchObject({
      title: expect.stringMatching(/revised measurements/i),
      kind: 'quote',
      waitingOn: 'James',
      sourceType: 'task',
      sourceId: quoteWrite.taskId,
      sinceDate: TODAY_NZ,
      followUpOn: TODAY_NZ,
      followUpDefault: 'message',
      note: expect.stringMatching(/revised measurements/i),
    });
    expect(result.proposals.find((proposal) => proposal.waiting)).toMatchObject({
      status: 'created',
      legacyFields: {
        waitResult: {
          waitId: 'wait-work-1',
          blocksTaskId: quoteWrite.taskId,
        },
      },
    });
  });
});
