import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';

const TODAY = '2026-12-10';

/**
 * A real spoken day dump. It mixes fixed appointments, corrections, travel,
 * errands, deadlines, instructions about the plan itself and a provisional
 * visit. Review must show one row per planned act, with each stated day and
 * clock on that act.
 */
const DECEMBER_DUMP = `Right, I need to get my week sorted because Monday is going to be pretty packed, and I have a bunch of things floating around that I haven't properly organised.

First, Monday the 14th of December, not Tuesday. I need to be up at 6:30, but that's just a personal reminder, not a task that needs scheduling. I want to leave home at 7:40 because I've got to be at the office by 8:15. Allow about 25 minutes for the drive, although traffic can make that 35, so don't schedule anything right up against that arrival.

At 8:30 I have a meeting with James about the Henderson project. Allow 45 minutes. Actually, make that an hour because we need to go through the revised numbers. I need to bring the latest cost breakdown and the updated project drawings. Those are two separate things I need to prepare beforehand, and I haven't finished either. The drawings need to be updated before I can properly finish the cost breakdown, so that's important.

After that, I need to call Sarah about the supplier quote. Ideally before 10 because she's apparently unavailable later in the morning. It should only take 15 minutes. I also need to email the revised quote to James, but don't do that until I've checked the figures against the spreadsheet.

At 9:45, actually no, move that to 10:15, I have a call with the accountant. Allow 30 minutes. I need to find the November statements before that call. The accountant also asked me to check the December transactions, but that doesn't need to happen before the call. I can do it afterwards.

I need to get the Henderson drawings to the printer on Monday. The printer closes at 5, and it's about 20 minutes away from the office. Don't make this a meeting. It's an errand. I need the drawings finalised first, and I should collect the printed copies before heading home.

Also, I promised I'd review the new onboarding flow for Dokkit. This is important. I reckon it'll take 90 minutes if I concentrate properly. I want to do it Monday, preferably in the afternoon, but it can move to Tuesday if Monday gets too crowded. I need to check the mobile opening sequence, the transition into the main workspace, and whether the hero product actually responds properly to navigation. These are three distinct review areas, not three separate meetings.

I also need to spend an hour on the Dokkit thinking engine audit. Specifically, check the temporal reasoning, the multi-day projection and the speech interpretation pipeline. I want this done before Wednesday because we're making decisions about the next implementation pass. It doesn't necessarily have to be Monday.

Lunch needs to happen somewhere between 12 and 1:30. Allow 30 minutes. Don't treat lunch as a work task.

At 11:30 I've got to take the car in for its service. Sorry, that's wrong — the service booking is actually Wednesday the 16th at 8:00 in the morning. It takes about 90 minutes, and I need to leave the car there. I don't need to do anything about that on Monday except make sure I have the service booking confirmation handy.

Monday afternoon I also need to ring the insurance company about the renewal. It's probably 20 minutes. Their office closes at 4:30, so this has to happen before then. I need to find the current policy documents first.

There's another thing: I need to book a table for dinner with Alex and Priya next Friday. That's Friday the 18th, around 7pm, three people including me. I haven't decided on a restaurant yet, so don't invent one or pretend it's booked. Just capture the booking requirement.

I need to get the latest ArchtechCRM changes reviewed too. Probably 45 minutes. This is lower priority than Dokkit, but I'd like to get it done by Tuesday evening. It involves checking the roofing job workflow and the Google Drive folder architecture. Don't mix this up with the Dokkit project.

I have to send Mum the photos from the weekend. That's a quick 10-minute job, and I'd like to do it Monday evening. Also, remind me to pick up milk on the way home. That's a small errand, but it needs to happen before I get home.

Now, the Henderson project has another complication. The client wants the revised proposal by Thursday morning. Before I can send it, James needs to approve the updated cost breakdown, and I need the final drawings from the printer. I should aim to have the proposal ready Wednesday afternoon, not Thursday morning. The actual sending should remain dependent on James approving it. Don't assume approval.

I also need to organise a site visit in Hamilton next week. It will probably be Thursday, but I haven't confirmed the time with the client. Travel from Auckland needs to be factored in. The visit itself should take about 90 minutes, and I'd prefer to travel down early enough that I'm not rushing. Don't create a confirmed appointment when the time is still unknown. I need to contact the client on Monday to confirm availability.

One more correction: the supplier call with Sarah is actually at 9:15, not just sometime before 10. It is a fixed call. The 8:30 James meeting stays exactly where it is. Don't move that.

I also need to finish the November expense reconciliation. Allow 60 minutes. It depends on receiving the last receipt from Sarah, which I haven't got yet. I can start the other reconciliation work without it, but I can't mark the whole thing complete.

There's a package arriving sometime Monday. I don't know the delivery window. I need to be available to receive it if possible, but don't invent a time or block out the entire day. Flag it as an unscheduled constraint that needs attention.

Finally, I want 30 minutes on Monday to review the week ahead and make sure the travel, meetings and outstanding approvals are all accounted for. Put that near the end of the working day, but don't let it conflict with the printer errand or the insurance call.

That's everything. And one last thing: the Dokkit onboarding review is more important than the ArchtechCRM review, the Henderson proposal is the highest priority overall, and the Hamilton site visit is still provisional. Please don't silently resolve conflicts by moving fixed appointments. Show me what doesn't fit and what needs clarification.`;

function run() {
  return interpretCapture({ text: DECEMBER_DUMP, source: 'text', todayIso: TODAY });
}

function find(result: ReturnType<typeof run>, pattern: RegExp) {
  return result.proposals.find((proposal) => pattern.test(proposal.summary));
}

describe('December day dump — one row per planned act', () => {
  it('does not turn plan instructions into review rows', () => {
    const { proposals } = run();
    const summaries = proposals.map((proposal) => proposal.summary);
    expect(summaries.some((summary) => /^take\.?$/i.test(summary))).toBe(false);
    expect(summaries.some((summary) => /heading home/i.test(summary))).toBe(false);
    expect(summaries.some((summary) => /^move to$/i.test(summary))).toBe(false);
    expect(summaries.some((summary) => /fixed call/i.test(summary))).toBe(false);
    expect(summaries.some((summary) => /drive folder architecture/i.test(summary))).toBe(false);
    expect(summaries.some((summary) => /make sure the travel/i.test(summary))).toBe(false);
    expect(summaries.some((summary) => /be up at 6:30/i.test(summary))).toBe(false);
  });

  it('keeps the Sarah call as one row with its corrected fixed time', () => {
    const result = run();
    const row = find(result, /call Sarah/i);
    expect(row).toMatchObject({
      intendedTime: '09:15',
      estimateMins: 15,
    });
    expect(result.proposals.filter((proposal) => /Sarah/i.test(proposal.summary))).toHaveLength(1);
  });

  it('replaces the 9:45 accountant call with the corrected 10:15 call', () => {
    const result = run();
    expect(result.proposals.some((proposal) => proposal.intendedTime === '09:45')).toBe(false);
    const row = find(result, /accountant/i);
    expect(row).toMatchObject({ intendedTime: '10:15', estimateMins: 30 });
    expect(result.proposals.filter((proposal) => /accountant/i.test(proposal.summary))).toHaveLength(1);
  });

  it('keeps the 8:30 James meeting at 8:30 for the corrected hour', () => {
    const result = run();
    const row = find(result, /meeting with James/i);
    expect(row).toMatchObject({
      intendedTime: '08:30',
      estimateMins: 60,
      timeRole: 'event',
    });
    expect(result.proposals.filter((proposal) => /with James/i.test(proposal.summary))).toHaveLength(1);
  });

  it('applies the car service correction as a replacement, not an extra row', () => {
    const result = run();
    const rows = result.proposals.filter((proposal) => /car in for its service/i.test(proposal.summary));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      surfaceDate: '2026-12-16',
      intendedTime: '08:00',
      estimateMins: 90,
    });
    expect(result.proposals.some((proposal) => proposal.intendedTime === '11:30')).toBe(false);
  });

  it('joins the stated day and clock to the insurance call', () => {
    const row = find(run(), /insurance company/i);
    expect(row).toMatchObject({ surfaceDate: '2026-12-14', intendedTime: '15:00' });
  });

  it('reads the dinner booking from the stated day of the month', () => {
    const row = find(run(), /book a table/i);
    expect(row).toMatchObject({ surfaceDate: '2026-12-18', intendedTime: '19:00' });
  });

  it('keeps the Dokkit review on Monday afternoon, not the Tuesday fallback', () => {
    const row = find(run(), /onboarding flow for Dokkit/i);
    expect(row).toMatchObject({ surfaceDate: '2026-12-14', intendedTime: '15:00', estimateMins: 90 });
  });

  it('puts the ArchtechCRM review on Tuesday evening', () => {
    const row = find(run(), /ArchtechCRM/i);
    expect(row).toMatchObject({ surfaceDate: '2026-12-15', intendedTime: '18:00', estimateMins: 45 });
  });

  it('keeps the photo send on Monday evening for ten minutes', () => {
    const row = find(run(), /Mum the photos/i);
    expect(row).toMatchObject({ surfaceDate: '2026-12-14', intendedTime: '18:00', estimateMins: 10 });
  });

  it('reads lunch as a non-work break starting at noon', () => {
    const row = find(run(), /^Lunch$/);
    expect(row).toMatchObject({ intendedTime: '12:00', estimateMins: 30, timeRole: 'event' });
  });

  it('does not move a meeting duration onto a preparation task', () => {
    const row = find(run(), /Finish the cost breakdown/i);
    expect(row?.estimateMins ?? null).toBeNull();
  });

  it('does not move the site visit duration onto the confirmation call', () => {
    const row = find(run(), /contact the client/i);
    expect(row?.estimateMins ?? null).toBeNull();
  });
});
