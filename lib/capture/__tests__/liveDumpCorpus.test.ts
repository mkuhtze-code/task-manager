import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals } from '../resolve';
import { cleanCaptureTranscript } from '../cleanTranscript';
import { createMaterialsOrderFallbackProposal, situationalDayAnchorToCaptureProposal } from '../proposal';
import { processCaptureSpeech } from '@/lib/speech/captureAdapter';

const TODAY = '2026-11-27';
const TOMORROW = '2026-11-28';

const F1 = "I'm on the tools all day today at Mellons Bay job. Call Jordan today at 2pm about the warranty. After that email Sarah the quote. Tomorrow morning head to Riverside Apartments before the inspection.";
const F2 = "Don't bother calling James he's already sorted, maybe inspect the flashing later if there's time, um actually scratch the maybe, definitely inspect the flashing at Mellons Bay this afternoon before I leave site then also call the merchant about the order no wait call them Monday not today and invoice Hobsen Street job Friday… actually Thursday at two pm while I'm on tools all day tomorrow at Riverside.";
const F1_VARIANT = "On the tools all day today at Mellons Bay job. Call Jordan at 2pm today about warranty. Then email Sarah the quote. Head to Riverside Apartments tomorrow morning before inspection.";
const F1_VARIANT_2 = "I'm on the tools all day today at Mellons Bay job. Call Jordan today at two pm about the warranty, then email Sarah the quote. Tomorrow morning head to Riverside Apartments before the inspection.";
const F2_VARIANT_1 = "James is already sorted, don't call him. Maybe inspect the flashing at Mellons Bay later if there's time, actually scratch the maybe, definitely inspect the flashing at Mellons Bay this afternoon before leaving site. Call the merchant about the order today, no wait call them Monday not today. Invoice the Hobsen Street job Friday… actually Thursday at 2pm. I'm on the tools all day tomorrow at Riverside Apartments.";
const F2_VARIANT_2 = "James has already been dealt with, so don't call him. Maybe inspect the flashing at Mellons Bay if there's time, scratch the maybe, definitely inspect the flashing at Mellons Bay this afternoon before leaving site. Call the merchant about the order today; no wait, call them Monday, not today. Invoice the Hobson Street job Thursday at two pm. Tomorrow I'm on the tools all day at Riverside Apartments.";
const F3 = "Same as last time but the other unit; office first then the bay then back to office; after the meeting with the engineer—if he shows—order the brackets and the long flashings, cable ties, markers and screws for Hobson and also Mellons if they're short; don't schedule the scaffold until the consent is back; when I'm done on tools at the apartments tomorrow can you remind me to ping Ben about warranties and also that thing with the invoice we talked about for the place near the roundabout not the one by the school.";

function run(text: string, source: 'text' | 'speech_transcript' = 'text') {
  return interpretCapture({ text, source, todayIso: TODAY });
}

function ground(text: string, source: 'text' | 'speech_transcript' = 'text') {
  const result = run(text, source);
  return resolveCaptureProposals({
    rawText: text,
    proposals: result.proposals,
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
}

describe('Capture live-dump corpus — proposal-local grounding and multi-act recall', () => {
  it('isolates a dated workday anchor when punctuation is missing before it', () => {
    const proposal = situationalDayAnchorToCaptureProposal(
      "Invoice the Hobson Street job Thursday at 2 pm Tomorrow I'm on the tools all day at Riverside Apartments.",
      TODAY,
    );
    if (!proposal || proposal.summary !== 'Tools at Riverside Apartments' ||
      proposal.sourceText !== "Tomorrow I'm on the tools all day at Riverside Apartments." ||
      proposal.surfaceDate !== TOMORROW) {
      throw new Error('F2 isolated work-anchor result: ' + JSON.stringify(proposal));
    }
    expect(proposal).toMatchObject({
      summary: 'Tools at Riverside Apartments',
      sourceText: "Tomorrow I'm on the tools all day at Riverside Apartments.",
      surfaceDate: TOMORROW,
    });
    expect(proposal?.sourceText).not.toMatch(/invoice|Hobson/i);

    const dayPart = situationalDayAnchorToCaptureProposal(
      "Invoice the Hobson Street job Thursday at 2 pm Tomorrow morning I'm on tools all day at Riverside Apartments.",
      TODAY,
    );
    expect(dayPart).toMatchObject({
      sourceText: "Tomorrow morning I'm on tools all day at Riverside Apartments.",
      surfaceDate: TOMORROW,
    });

    const subjectless = interpretCapture({
      text: 'Invoice the Hobson Street job Thursday at 2 pm on tools all day tomorrow at Riverside Apartments.',
      source: 'text',
      todayIso: TODAY,
    }).proposals;
    const invoice = subjectless.find((item) => /invoice/i.test(item.summary));
    const tools = subjectless.find((item) => /^Tools at Riverside Apartments$/i.test(item.summary));
    expect(invoice).toBeDefined();
    expect(tools).toBeDefined();
    expect(invoice?.sourceText).not.toMatch(/on tools|Riverside/i);
    expect(tools).toMatchObject({ surfaceDate: TOMORROW, sourceText: 'on tools all day tomorrow at Riverside Apartments.' });
  });
  it('F1: recovers four acts, carries after-that date, and confines Mellons to the tools span', () => {
    const proposals = ground(F1).filter((proposal) => !proposal.blocked);
    expect(proposals).toHaveLength(4);

    const tools = proposals.find((proposal) => /tools/i.test(proposal.summary));
    const jordan = proposals.find((proposal) => /Jordan/i.test(proposal.summary));
    const sarah = proposals.find((proposal) => /Sarah/i.test(proposal.summary));
    const riverside = proposals.find((proposal) => /Riverside/i.test(proposal.summary));

    expect(tools).toMatchObject({ surfaceDate: TODAY, timeRole: 'event', estimateMins: 480, jobId: 'job-mellons' });
    expect(jordan).toMatchObject({ dueDate: TODAY, intendedTime: '14:00' });
    expect(sarah?.dueDate ?? sarah?.surfaceDate).toBe(TODAY);
    expect(riverside?.surfaceDate ?? riverside?.dueDate).toBe(TOMORROW);
    expect(jordan?.jobId).not.toBe('job-mellons');
    expect(sarah?.jobId).not.toBe('job-mellons');
    expect(riverside?.jobId).not.toBe('job-mellons');
    expect([jordan, sarah, riverside].every((proposal) => proposal?.locationText !== 'Mellons Bay')).toBe(true);
  });

  it('F2: separates correction, merchant, invoice and tomorrow work; strips negation and residue', () => {
    const proposals = ground(F2).filter((proposal) => !proposal.blocked);
    expect(
      proposals.length,
      JSON.stringify(proposals.map(({ summary, sourceText, dueDate, surfaceDate, intendedTime, jobId, locationText }) => ({ summary, sourceText, dueDate, surfaceDate, intendedTime, jobId, locationText }))),
    ).toBeGreaterThanOrEqual(4);

    const flashing = proposals.find((proposal) => /inspect.*flashing|flashing.*inspect/i.test(proposal.summary));
    const merchant = proposals.find((proposal) => /merchant/i.test(proposal.summary));
    const invoice = proposals.find((proposal) => /invoice/i.test(proposal.summary));
    const tools = proposals.find((proposal) => /^Tools at Riverside(?: Apartments)?$/i.test(proposal.summary));

    expect(flashing).toBeDefined();
    expect(flashing?.surfaceDate ?? flashing?.dueDate).toBe(TODAY);
    expect(flashing?.summary).not.toMatch(/maybe|scratch|no wait|not today/i);
    expect(merchant).toBeDefined();
    expect(merchant?.dueDate ?? merchant?.surfaceDate).toBe('2026-11-30');
    expect(merchant?.summary).not.toMatch(/no wait|not today/i);
    expect(invoice, JSON.stringify(proposals.map(({ summary, sourceText, dueDate, surfaceDate, intendedTime, jobId }) => ({ summary, sourceText, dueDate, surfaceDate, intendedTime, jobId })))).toBeDefined();
    expect(invoice?.dueDate).toBe('2026-12-03');
    expect(invoice?.intendedTime).toBe('14:00');
    expect(invoice?.jobId).toBe('job-hobson');
    expect(flashing?.jobId).toBe('job-mellons');
    expect(merchant?.jobId).not.toBe('job-mellons');
    expect(tools).toMatchObject({ surfaceDate: TOMORROW, timeRole: 'event', estimateMins: 480, jobId: 'job-riverside' });
    // Preserve the utterance's actual discourse marker; do not rewrite
    // "while I'm" into a canonicalized "Tomorrow I'm" source span.
    expect(tools?.sourceText).toMatch(/^while I'm on tools all day tomorrow at Riverside\.?$/i);
    expect(tools?.sourceText).not.toMatch(/invoice|Hobson/i);
    expect(tools?.locationText).toMatch(/Riverside/i);
    expect(proposals.some((proposal) => /James/i.test(proposal.summary))).toBe(false);
  });

  it('F1 wording variant: keeps the same four proposal homes and local grounding', () => {
    const proposals = ground(F1_VARIANT).filter((proposal) => !proposal.blocked);
    expect(proposals).toHaveLength(4);
    const tools = proposals.find((proposal) => /tools/i.test(proposal.summary));
    const jordan = proposals.find((proposal) => /Jordan/i.test(proposal.summary));
    const sarah = proposals.find((proposal) => /Sarah/i.test(proposal.summary));
    const riverside = proposals.find((proposal) => /Riverside/i.test(proposal.summary));
    expect(tools?.jobId).toBe('job-mellons');
    expect(jordan?.jobId).not.toBe('job-mellons');
    expect(sarah?.jobId).not.toBe('job-mellons');
    expect(riverside?.jobId).not.toBe('job-mellons');
    expect(jordan?.intendedTime).toBe('14:00');
    expect(riverside?.surfaceDate ?? riverside?.dueDate).toBe(TOMORROW);
  });

  it('F1 second wording variant: preserves all four actions and proposal-local job homes', () => {
    const proposals = ground(F1_VARIANT_2).filter((proposal) => !proposal.blocked);
    expect(proposals).toHaveLength(4);
    expect(proposals.find((proposal) => /tools/i.test(proposal.summary))?.jobId).toBe('job-mellons');
    expect(proposals.find((proposal) => /Jordan/i.test(proposal.summary))?.intendedTime).toBe('14:00');
    expect(proposals.find((proposal) => /Riverside/i.test(proposal.summary))?.jobId).toBe('job-riverside');
  });

  it.each([F2_VARIANT_1, F2_VARIANT_2])('F2 wording variant keeps corrected acts and strips residue: %s', (text) => {
    const proposals = ground(text).filter((proposal) => !proposal.blocked);
    const flashing = proposals.find((proposal) => /flashing/i.test(proposal.summary));
    const merchant = proposals.find((proposal) => /merchant/i.test(proposal.summary));
    const invoice = proposals.find((proposal) => /invoice/i.test(proposal.summary));
    const tools = proposals.find((proposal) => /^Tools at Riverside(?: Apartments)?$/i.test(proposal.summary));
    expect(flashing).toBeDefined();
    expect(merchant).toBeDefined();
    expect(invoice).toBeDefined();
    expect(tools).toBeDefined();
    expect(flashing?.summary).not.toMatch(/maybe|scratch|no wait|not today/i);
    expect(merchant?.summary).not.toMatch(/no wait|not today/i);
    expect(invoice?.summary).not.toMatch(/no wait|not today/i);
    expect(flashing?.jobId).toBe('job-mellons');
    expect(invoice?.jobId).toBe('job-hobson');
    expect(
      tools?.jobId,
      JSON.stringify(proposals.map(({ summary, sourceText, jobId, actId }) => ({ summary, sourceText, jobId, actId }))),
    ).toBe('job-riverside');
    expect(tools?.sourceText).not.toMatch(/invoice|Hobson/i);
    expect(proposals.some((proposal) => /James/i.test(proposal.summary))).toBe(false);
  });

  it.each([F1, F2, F3])('keeps typed and speech interpretation identical for live dump: %s', (text) => {
    const shape = (source: 'text' | 'speech_transcript') => run(text, source).proposals.map((proposal) => ({
      summary: proposal.summary,
      sourceText: proposal.sourceText,
      surfaceDate: proposal.surfaceDate,
      dueDate: proposal.dueDate,
      intendedTime: proposal.intendedTime,
      timeRole: proposal.timeRole,
      estimateMins: proposal.estimateMins,
      jobId: proposal.jobId,
      locationText: proposal.locationText,
      blocked: proposal.blocked,
    }));
    expect(shape('speech_transcript')).toEqual(shape('text'));
  });

  it('F3: retains route, one materials list act and the tomorrow Ben reminder', () => {
    const proposals = ground(F3).filter((proposal) => !proposal.blocked);
    expect(
      proposals.length,
      JSON.stringify(proposals.map(({ summary, sourceText, dueDate, surfaceDate, intendedTime, jobId, locationText, reason }) => ({ summary, sourceText, dueDate, surfaceDate, intendedTime, jobId, locationText, reason }))),
    ).toBeGreaterThanOrEqual(3);

    const route = proposals.find((proposal) => /office/i.test(proposal.summary) && /bay/i.test(proposal.summary));
    const materials = proposals.find((proposal) =>
      /order/i.test(proposal.summary) &&
      /bracket/i.test(proposal.summary) &&
      /flash/i.test(proposal.summary) &&
      /cable ties|ties/i.test(proposal.summary) &&
      /markers/i.test(proposal.summary) &&
      /screws/i.test(proposal.summary)
    );
    const ben = proposals.find((proposal) => /Ben/i.test(proposal.summary) && /warrant/i.test(proposal.summary));
    const directOrder = processCaptureSpeech({
      todayIso: TODAY,
      text: 'order the brackets and the long flashings, cable ties, markers and screws for Hobson',
    });
    const cleanedDump = cleanCaptureTranscript(F3);
    const fallbackProbe = createMaterialsOrderFallbackProposal(cleanedDump);

    expect(route).toBeDefined();
    expect(materials, JSON.stringify({
      proposals: proposals.map(({ summary, sourceText, dueDate, surfaceDate, jobId }) => ({ summary, sourceText, dueDate, surfaceDate, jobId })),
      directOrder: directOrder.proposals.map(({ summary, sourceText }) => ({ summary, sourceText })),
      cleanedDump,
      fallbackProbe,
    })).toBeDefined();
    expect(ben).toBeDefined();
    expect(ben?.surfaceDate ?? ben?.dueDate).toBe(TOMORROW);
    expect(ben?.jobId).not.toBe('job-mellons');
    expect(ben?.summary).not.toMatch(/invoice/i);
    expect(materials?.jobId).toBeNull();
    expect(proposals.some((proposal) => /scaffold/i.test(proposal.summary))).toBe(false);
    expect(proposals.filter((proposal) => /bracket|flashings|cable ties|markers|screws/i.test(proposal.summary))).toHaveLength(1);
  });
});
