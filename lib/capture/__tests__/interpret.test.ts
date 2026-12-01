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
