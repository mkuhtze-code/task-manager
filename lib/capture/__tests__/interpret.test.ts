import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { speechResultToCaptureInterpretation } from '../proposal';
import { processCaptureSpeech, type CaptureSpeechResult } from '@/lib/speech';

const TODAY = '2026-11-11';

describe('interpretCapture — one deterministic interpretation entry', () => {
  it('interprets typed-style single action as one create proposal', () => {
    const result = interpretCapture({
      text: 'Call John tomorrow.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.outcome).toBe('single');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      operation: 'create',
      summary: expect.stringMatching(/call john/i),
      blocked: false,
    });
  });

  it('keeps the motivating context in the source span of a sole act', () => {
    const result = interpretCapture({
      text: "The membrane looks blistered in two spots; take photos for the report, but don't patch it before the inspector arrives.",
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary.toLowerCase()).toContain('take photos');
    expect(result.proposals[0].sourceText?.toLowerCase()).toContain('membrane');
    expect(result.proposals[0].sourceText?.toLowerCase()).toContain('two spots');
    // Evidence is a verbatim slice of the dump, not rebuilt copy.
    expect(
      "The membrane looks blistered in two spots; take photos for the report, but don't patch it before the inspector arrives."
        .includes(result.proposals[0].sourceText ?? '')
    ).toBe(true);
  });

  it('attaches only unowned context and never a sibling act', () => {
    const result = interpretCapture({
      text: 'Reconcile the statement today; if the transfer is missing, ask the bank before marking the invoice unpaid.',
      source: 'text',
      todayIso: TODAY,
    });

    const ask = result.proposals.find((proposal) => /ask the bank/i.test(proposal.summary));
    const reconcile = result.proposals.find((proposal) => /reconcile/i.test(proposal.summary));
    expect(ask?.sourceText?.toLowerCase()).toContain('transfer');
    expect(ask?.sourceText?.toLowerCase()).not.toContain('reconcile');
    expect(reconcile?.sourceText?.toLowerCase()).not.toContain('ask the bank');
  });

  it('keeps a trailing constraint with the act it limits', () => {
    const result = interpretCapture({
      text: 'If the 6:10 train is cancelled, find another route; otherwise leave the booking alone.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary.toLowerCase()).toContain('route');
    expect(result.proposals[0].sourceText?.toLowerCase()).toContain('booking');
  });

  it('attaches trailing constraint evidence even when a sibling act exists', () => {
    const result = interpretCapture({
      text: "The export fails only when the filename contains an ampersand; record that pattern, don't change the files yet.",
      source: 'text',
      todayIso: TODAY,
    });

    const record = result.proposals.find((proposal) => /record/i.test(proposal.summary));
    expect(record?.sourceText?.toLowerCase()).toContain('files');
    const failing = result.proposals.find((proposal) => /export fails/i.test(proposal.summary));
    expect(failing?.sourceText?.toLowerCase()).not.toContain('files');
  });

  it('keeps a corrected destination at its original kind', () => {
    const result = interpretCapture({
      text: 'Drop the keys at the hotel near the station—no, the one by the museum.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals[0].summary.toLowerCase()).toContain('hotel by the museum');
  });

  it('does not turn a stated limit into a commitment claim', () => {
    const result = interpretCapture({
      text: "They asked whether we can refund delivery, and I told them I'd check, not that we'd do it.",
      source: 'text',
      todayIso: TODAY,
    });

    const summaries = result.proposals.map((proposal) => proposal.summary).join(' ');
    expect(summaries.toLowerCase()).toContain('check');
    expect(summaries.toLowerCase()).not.toContain('do it');
  });

  it('interprets a multi-act day dump as ordered proposals in the same shape', () => {
    const result = interpretCapture({
      text: 'Prepare the weekly toolbox talk about 20 minutes.\nCall the scaffold yard about next week\'s delivery.\nWrite up the concrete test results about 35 minutes.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.outcome).toBe('multiple');
    expect(result.proposals).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.summary.toLowerCase())).toEqual(
      expect.arrayContaining([
        expect.stringContaining('toolbox'),
        expect.stringContaining('scaffold'),
        expect.stringContaining('concrete'),
      ])
    );
    expect(result.proposals[0].summary.toLowerCase()).toContain('toolbox');
    expect(result.proposals[1].summary.toLowerCase()).toContain('scaffold');
    expect(result.proposals[2].summary.toLowerCase()).toContain('concrete');
    expect(result.proposals.every((proposal) => proposal.operation === 'create')).toBe(true);
  });


  it('keeps the call and ordered office-to-Mellons-Bay sequence as two canonical proposals', () => {
    const result = interpretCapture({
      text: 'Call Jordan tomorrow around 2pm about the warranties. Head to the office first before heading to Mellons Bay tomorrow morning.',
      source: 'text',
      todayIso: TODAY,
    });
    expect(result.outcome).toBe('multiple');
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals[0].summary.toLowerCase()).toContain('jordan');
    expect(result.proposals[1].summary.toLowerCase()).toContain('mellons bay');
    expect(result.proposals[1].sourceText?.toLowerCase()).toContain('office first before heading');
    expect(result.proposals[1].locationText).toBe('Mellons Bay');
    expect(result.proposals[1].legacyFields?.temporalRaw).toBe('tomorrow morning');
  });

  it('does not turn speculative or question-like utterances into fake creates', () => {
    const speculative = interpretCapture({
      text: 'Maybe I should call the supplier tomorrow.',
      source: 'text',
      todayIso: TODAY,
    });
    const question = interpretCapture({
      text: 'Could you explain what I should do about the supplier?',
      source: 'text',
      todayIso: TODAY,
    });

    expect(speculative.proposals).toHaveLength(0);
    expect(speculative.outcome).toBe('none');
    expect(question.proposals).toHaveLength(0);
    expect(['none', 'clarify']).toContain(question.outcome);
  });

  it('keeps clarification and blocked states explicit without fake actionable items', () => {
    const clarifySpeech = {
      rawText: 'What should I do about this?',
      outcome: 'ASK_CLARIFICATION',
      uiMode: 'ask_clarification',
      surfaceSummary: 'Please clarify the intended action.',
      proposals: [],
    } as unknown as CaptureSpeechResult;
    const blockedSpeech = {
      rawText: 'Maybe call Ben',
      outcome: 'DO_NOT_CREATE',
      uiMode: 'confirm_proposals',
      proposals: [{
        actId: 'blocked-act',
        summary: 'Call Ben',
        blocked: true,
        reason: 'speculative_not_commitment',
      }],
    } as unknown as CaptureSpeechResult;
    const clarify = interpretCapture({
      text: clarifySpeech.rawText,
      source: 'speech_transcript',
      speechResult: clarifySpeech,
    });
    const blocked = interpretCapture({
      text: blockedSpeech.rawText,
      source: 'speech_transcript',
      speechResult: blockedSpeech,
    });

    // Older/mock speech artifacts may not carry the optional pipeline object.
    // Capture must still preserve clarification rather than crashing while
    // attempting to construct an advisory semantic envelope.
    expect(clarify).toMatchObject({ outcome: 'clarify', proposals: [], semanticEnvelope: undefined });
    expect(blocked.outcome).toBe('blocked');
    expect(blocked.proposals).toHaveLength(1);
    expect(blocked.proposals[0]).toMatchObject({
      blocked: true,
      blockReason: 'speculative_not_commitment',
      operation: 'create',
    });
    const mixedSpeech = {
      rawText: 'Call Ben, but maybe email Sarah.',
      outcome: 'CREATE_TASK',
      uiMode: 'confirm_proposals',
      proposals: [
        { actId: 'act-create', summary: 'Call Ben', blocked: false, reason: 'positive_action' },
        { actId: 'act-blocked', summary: 'Email Sarah', blocked: true, reason: 'speculative_not_commitment' },
      ],
    } as unknown as CaptureSpeechResult;
    const mixed = interpretCapture({
      text: mixedSpeech.rawText,
      source: 'speech_transcript',
      speechResult: mixedSpeech,
    });
    expect(mixed.outcome).toBe('single');
    expect(mixed.proposals).toHaveLength(2);
    expect(mixed.proposals[0].summary).toBe('Call Ben');
    expect(mixed.proposals[1]).toMatchObject({ blocked: true });
  });

  it('emits a full semantic envelope alongside the canonical proposal projection', () => {
    const result = interpretCapture({
      text: 'Email Alex on Wednesday, no wait, Thursday. Call Sam at 3pm.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.semanticEnvelope).toMatchObject({
      contract: 'dokkit.semantic-envelope',
      version: 1,
      source: { kind: 'typed', system: 'speech-pipeline' },
      provenance: { lossyProjection: false },
    });
    expect(result.semanticEnvelope?.acts.length).toBeGreaterThan(1);
    expect(result.semanticEnvelope?.correctionChain).toEqual(
      expect.arrayContaining([expect.objectContaining({ from: 'Wednesday', to: 'Thursday', facet: 'date' })]),
    );
    expect(result.proposals.length).toBeGreaterThan(0);
  });

  it('produces deterministic proposal IDs for repeated identical input', () => {
    const input = {
      text: 'Email Sarah the revised proposal tomorrow.',
      source: 'text' as const,
      todayIso: TODAY,
    };
    const first = interpretCapture(input);
    const second = interpretCapture(input);

    expect(second.proposals.map((proposal) => proposal.proposalId)).toEqual(
      first.proposals.map((proposal) => proposal.proposalId)
    );
  });

  it('matches the speech adapter projection for a multi-act utterance', () => {
    const text = 'Prepare the weekly toolbox talk about 20 minutes.\nCall the scaffold yard about next week\'s delivery.\nWrite up the concrete test results about 35 minutes.';
    const directSpeech = processCaptureSpeech({ text, todayIso: TODAY });
    const expected = speechResultToCaptureInterpretation(directSpeech, TODAY);
    const actual = interpretCapture({
      text,
      source: 'speech_transcript',
      todayIso: TODAY,
    });

    expect(actual.outcome).toBe('multiple');
    expect(actual.proposals).toHaveLength(3);
    expect(actual.outcome).toBe(expected.outcome);
    expect(actual.proposals.map((proposal) => ({
      summary: proposal.summary,
      operation: proposal.operation,
      blocked: proposal.blocked,
      reason: proposal.reason,
    }))).toEqual(expected.proposals.map((proposal) => ({
      summary: proposal.summary,
      operation: proposal.operation,
      blocked: proposal.blocked,
      reason: proposal.reason,
    })));
    expect(actual.proposals.map((proposal) => proposal.proposalId)).toEqual(
      expected.proposals.map((proposal) => proposal.proposalId)
    );
  });

  it('preserves the one-item create regression through the shared API', () => {
    const result = interpretCapture({
      text: 'Check the measurements next week.',
      source: 'speech_transcript',
      todayIso: TODAY,
    });

    expect(result.outcome).toBe('single');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].operation).toBe('create');
  });


  it('treats a causative revision as the act and keeps its no-change tail as evidence', () => {
    const result = interpretCapture({
      text: 'Make the banner calmer and keep the footer as it is.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].blocked).toBe(false);
    expect(result.proposals[0].summary).toMatch(/make the banner calmer/i);
    expect(result.proposals[0].sourceText?.toLowerCase()).toContain('footer');
  });

  it('binds a second object pronoun to the object the same act named', () => {
    const result = interpretCapture({
      text: 'Place the tray beside the sink and keep it away from the heat.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].blocked).toBe(false);
    expect(result.proposals[0].reason).toBe('positive_action');
  });

  it('binds a pronoun to the noun a condition introduces', () => {
    const result = interpretCapture({
      text: 'If the pump fails, flag it for inspection.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].blocked).toBe(false);
    expect(result.proposals[0].summary).toMatch(/flag it for inspection/i);
    expect(result.proposals[0].sourceText?.toLowerCase()).toContain('pump');
  });

  it('never stages a negated condition clause as its own task', () => {
    const result = interpretCapture({
      text: 'If the sample does not fit, flag it rather than forcing it.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].blocked).toBe(false);
    expect(result.proposals.some((proposal) => /does not fit/i.test(proposal.summary))).toBe(false);
  });

  it('keeps a bare pronoun revision blocked when no antecedent exists', () => {
    const result = interpretCapture({
      text: 'Make it clearer.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.proposals.every((proposal) => proposal.blocked)).toBe(true);
  });

  it('extracts the requested warranty follow-up from the message body', () => {
    const result = interpretCapture({
      text: 'Send through the material warranty documents for 12 Munstead Flashing to Keagan by Friday',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.outcome).toBe('single');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary).toMatch(/send.*material warranty/i);
    expect(result.proposals[0].summary).toContain('12 Munstead Flashing');
    expect(result.proposals[0].summary).toContain('Keagan');
  });
});

describe('interpretCapture — dock transcription provenance', () => {
  const evidence = {
    path: 'web_speech' as const,
    provider: 'browser-web-speech',
    providerVersion: null,
    language: 'en-NZ',
    confidence: 0.72,
    confidenceBand: 'medium' as const,
    durationMs: 1200,
    capturedAt: '2026-12-10T00:00:00.000Z',
  };

  it('carries the provider and score into the dock semantic envelope', () => {
    const result = interpretCapture({
      text: 'Call Ben tomorrow.',
      source: 'speech_transcript',
      todayIso: TODAY,
      transcription: evidence,
    });

    expect(result.semanticEnvelope?.source.transcription).toMatchObject({
      path: 'web_speech',
      provider: 'browser-web-speech',
      language: 'en-NZ',
      confidence: 0.72,
      confidenceBand: 'medium',
    });
  });

  it('does not invent transcription evidence for typed input', () => {
    const result = interpretCapture({
      text: 'Call Ben tomorrow.',
      source: 'text',
      todayIso: TODAY,
    });

    expect(result.semanticEnvelope?.source.transcription).toBeUndefined();
  });
});
