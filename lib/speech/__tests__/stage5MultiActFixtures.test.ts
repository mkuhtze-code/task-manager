import { describe, expect, it } from 'vitest';
import { processCaptureSpeech } from '../captureAdapter';
import { extractActionClauses } from '../multiClause';
import { normaliseSpeech } from '../normalise';
import { speechResultToCaptureInterpretation } from '@/lib/capture/proposal';

const TODAY = '2026-10-25';

describe('Stage 5 multi-act acceptance fixtures', () => {
  it('splits the Riverside day dump into exactly three proposals', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: 'Draft the site induction checklist for Riverside Block B about 25 minutes. Email the engineer the revised pour sequence. Buy cable ties and a pack of markers before Friday.',
    });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual(['draft', 'email', 'buy']);
  });

  it('splits the Lakeside / Harbour View / spare keys dump into exactly three proposals', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: "Meet the tiler at Lakeside Warehouse at 7:30 tomorrow for a measure-up. Book a table for 6:30 Thursday at Harbour View Bistro. Drop the spare keys at Mum's place on the way home.",
    });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual(['meet', 'book', 'drop']);
  });

  it('splits the variation / invoice / skip bin / SWMS dump into exactly four proposals', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: 'Write the variation claim for job 448 about 40 minutes. Chase invoice 8891 from the plasterer. Schedule a skip bin for Monday morning. Print two copies of the SWMS for the site hut.',
    });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(4);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual(['write', 'chase', 'schedule', 'print']);
  });
});


  it('splits Fixture D into three proposals (duration + deadline language)', () => {
    const result = processCaptureSpeech({ todayIso: TODAY, text: 'Prepare the weekly toolbox talk about 20 minutes.\nCall the scaffold yard about next week\'s delivery.\nWrite up the concrete test results about 35 minutes.' });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(3);
  });

  it('splits Fixture E into three proposals (places + booking act)', () => {
    const result = processCaptureSpeech({ todayIso: TODAY, text: 'Pick up the grinder from Eastside Tool Depot before lunch.\nBook a table for 7pm Saturday at Rosa\'s Kitchen.\nMeet the client at North Gate entrance at 8am Monday.' });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(3);
  });

  it('splits Fixture F into four proposals (by-deadline)', () => {
    const result = processCaptureSpeech({ todayIso: TODAY, text: 'Order replacement blades for the skill saw.\nEmail the council officer the updated traffic plan tomorrow.\nClean out the ute before the weekend.\nSubmit the timesheet by Wednesday.' });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(4);
  });

  it('extracts independent commitments from the Thursday day-dump without promoting scene-setting or urgency modifiers', () => {
    const normalizedPrinter = normaliseSpeech("The printer is running out of ink so order a replacement, but don't make that urgent.");
    expect(normalizedPrinter.normalisedText.toLowerCase()).toContain("order a replacement, but don't make that urgent");
    expect(normalizedPrinter.corrections).toHaveLength(0);
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: "Thursday is getting complicated. I need to get the car serviced before the weekend, preferably somewhere near work. I also promised Sarah I'd send her the revised proposal before our 2pm meeting. The printer is running out of ink so order a replacement, but don't make that urgent. I need to collect Mum's prescription on the way home, and I should probably move the groceries to Friday because Thursday is already looking full. Also, remind me to call James and send the invoice.",
    });
    expect(result.collection).toBeNull();
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals.length).toBeGreaterThanOrEqual(5);
    const sarahProposal = result.proposals.find((proposal) =>
      `${proposal.summary} ${proposal.objectText ?? ''}`.toLowerCase().includes('sarah')
    );
    expect(sarahProposal).toBeDefined();
    expect(sarahProposal?.actionVerb).toBe('send');
    expect(`${sarahProposal?.summary} ${sarahProposal?.objectText ?? ''}`.toLowerCase()).toContain('proposal');
    const grounded = result.proposals.map((proposal) => `${proposal.summary} ${proposal.objectText ?? ''}`.toLowerCase()).join(' ');
    for (const anchor of ['car', 'serviced', 'sarah', 'proposal', 'replacement', 'prescription', 'groceries', 'james', 'invoice']) {
      expect(grounded).toContain(anchor);
    }
    expect(grounded).not.toContain('getting complicated');
    expect(grounded).not.toContain("don't make that urgent");
  });



  it('splits a Jordan call from the ordered office-to-Mellons Bay travel act', () => {
    const text = 'Call Jordan tomorrow around 2pm about the warranties. Head to the office first before heading to Mellons Bay tomorrow morning.';
    const result = processCaptureSpeech({ todayIso: TODAY, text });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals[0].summary.toLowerCase()).toContain('jordan');
    expect(result.proposals[0].summary.toLowerCase()).toContain('warrant');
    expect(result.proposals[1].summary.toLowerCase()).toContain('office');
    expect(result.proposals[1].summary.toLowerCase()).toContain('mellons bay');
    expect(result.proposals[1].summary.toLowerCase()).not.toContain('jordan');
    expect(result.proposals[1].summary.toLowerCase()).not.toContain('warrant');
  });

describe('line-separated Capture acceptance', () => {
  it('keeps five separate work instructions separate and proposal-local', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: [
        'Remind call Dana about the test invoice',
        'Order 20 roofing screws for Glade Place about 10 minutes',
        'Pick up sample flashing from Bunnings Albany for Zelo at 2pm today',
        'Email Priya the test quote',
        'Call Sam about the gutter measurements for Munstead Place next Monday',
      ].join('\n'),
    });

    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    const capture = speechResultToCaptureInterpretation(result, TODAY);
    expect(capture.proposals).toHaveLength(5);
    const summaries = capture.proposals.map((proposal) => proposal.summary.toLowerCase());
    expect(summaries[0]).toContain('dana');
    expect(summaries[0]).not.toContain('10 minutes');
    expect(capture.proposals[0].estimateMins).toBeNull();
    expect(capture.proposals[1].estimateMins).toBe(10);
    expect(summaries[1]).toContain('roofing screws');
    expect(summaries[1]).toContain('glade place');
    expect(summaries[2]).toContain('flashing');
    expect(capture.proposals[2].locationText).toBe('Bunnings Albany');
    expect(summaries[2]).toContain('zelo');
    expect(summaries[3]).toContain('priya');
    expect(summaries[4]).toContain('munstead place');
    expect(summaries[4]).not.toMatch(/\bnext\b/);
  });
});

describe('deterministic commitment-frame segmentation', () => {
  it('separates independent speaker commitments and reminder actions without splitting compound objects', () => {
    const clauses = extractActionClauses(
      "I need to collect Mum's prescription, and I should move the groceries to Friday. Also, remind me to call James and send the invoice."
    );
    expect(clauses.map((clause) => clause.raw)).toEqual([
      "I need to collect Mum's prescription,",
      'I should move the groceries to Friday.',
      'call James',
      'send the invoice.',
    ]);
    expect(clauses.map((clause) => clause.verbs[0])).toEqual([
      'collect',
      'move',
      'call',
      'send',
    ]);
  });


  it('keeps an independent positive action when a sibling action is explicitly negated', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: "Call Ben tomorrow, but don't call Sarah.",
    });
    expect(result.outcome).toBe('CREATE_TASK');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary.toLowerCase()).toContain('ben');
    expect(result.proposals[0].summary.toLowerCase()).not.toContain('sarah');
    expect(result.mustNotCreateTask).toBe(false);
  });

  it('separates situational context from an imperative introduced by so', () => {
    const clauses = extractActionClauses(
      'The printer is running out of ink so order a replacement, but don\'t make that urgent.'
    );
    expect(clauses).toHaveLength(3);
    expect(clauses[0].verbs).toEqual([]);
    expect(clauses[1].verbs).toContain('order');
    expect(clauses[1].raw.toLowerCase()).toContain('replacement');
    expect(clauses.some((clause) => /don['’]t make that urgent/i.test(clause.raw))).toBe(true);
  });

  it('keeps the positive task separate from a negated urgency modifier', () => {
    const clauses = extractActionClauses(
      "Order a replacement printer cartridge, but don't make that urgent."
    );
    expect(clauses.map((clause) => clause.raw)).toEqual([
      'Order a replacement printer cartridge',
      "don't make that urgent.",
    ]);
    expect(clauses[0].verbs).toContain('order');
    expect(clauses[1].verbs).toEqual([]);
  });

  it('does not split a compound object into unrelated actions', () => {
    const clauses = extractActionClauses('Buy cable ties and a pack of markers before Friday.');
    expect(clauses).toHaveLength(1);
    expect(clauses[0].raw).toBe('Buy cable ties and a pack of markers before Friday.');
  });
});

describe('line-separated capture regression', () => {
  it('keeps each line as its own act and prevents estimate/time leakage between lines', () => {
    const input = [
      'Remind me to call Dana about the test invoice tomorrow at 9am',
      'Order 20 roofing screws for Glade Place, about 10 minutes, on Friday',
      'Pick up sample flashing from Bunnings Albany at 2pm today for Zelo',
      'Email Priya the test quote by 5pm Thursday',
      'Call Sam about the gutter measurements for Munstead Place next Monday, 30 minutes',
    ].join('\n');
    const result = processCaptureSpeech({ todayIso: '2026-12-02', text: input });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(5);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual([
      'remind', 'order', 'pick up', 'email', 'call',
    ]);
    expect(result.proposals[0].summary.toLowerCase()).toContain('dana');
    expect(result.proposals[0].summary.toLowerCase()).not.toContain('roofing screws');
    expect(result.proposals[1].summary.toLowerCase()).toContain('roofing screws');
    expect(result.proposals[2].summary.toLowerCase()).toContain('flashing');
    expect(result.proposals[3].summary.toLowerCase()).toContain('priya');
    expect(result.proposals[4].summary.toLowerCase()).toContain('sam');
  });
});
