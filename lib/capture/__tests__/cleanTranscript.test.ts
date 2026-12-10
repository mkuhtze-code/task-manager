import { describe, expect, it } from 'vitest';
import { applyCaptureSpeechCorrections, applyCaptureSpokenCorrections, cleanCaptureTranscript, learnCaptureSpeechCorrection, normalizeCaptureSpokenTimes, normalizeCaptureWorkspaceLexicon } from '../cleanTranscript';

describe('cleanCaptureTranscript', () => {
  it('removes hesitation fillers without damaging action order or connectors', () => {
    expect(cleanCaptureTranscript('Um call Ben before lunch and then uh email Sarah after the site visit'))
      .toBe('call Ben before lunch and then email Sarah after the site visit.');
  });

  it('preserves explicit line breaks as separate Capture boundaries', () => {
    const cleaned = cleanCaptureTranscript(
      'Call Dana tomorrow at 9am\nOrder screws for Glade Place\nPick up flashing from Bunnings Albany',
    );
    expect(cleaned.split('\n')).toHaveLength(3);
    expect(cleaned).toContain('Call Dana tomorrow at 9am');
    expect(cleaned).toContain('Order screws for Glade Place');
    expect(cleaned).toContain('Pick up flashing from Bunnings Albany');
  });

  it('preserves list and sentence breaks while removing marked you-know filler', () => {
    expect(cleanCaptureTranscript('Pick up timber, you know, then drop it at Hobson Street; call Ben'))
      .toBe('Pick up timber, then drop it at Hobson Street; call Ben.');
  });

  it('prefers an explicit spoken temporal correction across Unicode and three-dot pauses', () => {
    expect(cleanCaptureTranscript('Call the supplier tomorrow… actually, Friday'))
      .toBe('Call the supplier Friday.');
    expect(cleanCaptureTranscript('Call the supplier tomorrow... actually, Friday'))
      .toBe('Call the supplier Friday.');
  });

  it('biases a high-similarity unique lexicon match and leaves ambiguous matches alone', () => {
    expect(cleanCaptureTranscript('Meet at Hobsen Street', ['Hobson Street']))
      .toBe('Meet at Hobson Street.');
    expect(cleanCaptureTranscript('Meet at Hobsen', ['Hobson', 'Hobsen']))
      .toBe('Meet at Hobsen.');
    // A non-trivial ASR error must survive cleanup for explicit user correction.
    expect(cleanCaptureTranscript('Meet Hobzun Street', ['Hobson Street']))
      .toBe('Meet Hobzun Street.');
  });

  it('resolves temporal corrections in either direction without losing the act', () => {
    expect(applyCaptureSpokenCorrections('Friday… actually Thursday')).toBe('Thursday');
    expect(cleanCaptureTranscript('Call Jordan Friday… actually Thursday at two pm'))
      .toBe('Call Jordan Thursday at 2 pm.');
    expect(cleanCaptureTranscript('Call Jordan Friday... actually Thursday at 2 pm'))
      .toBe('Call Jordan Thursday at 2 pm.');
    expect(cleanCaptureTranscript('Call Jordan at 2pm, no sorry at 3pm'))
      .toBe('Call Jordan at 3pm.');
  });

  it('removes the superseded date and no-wait residue from a corrected action', () => {
    expect(cleanCaptureTranscript(
      'Call the merchant about the order today, no wait call them Monday not today'
    )).toBe('Call the merchant about the order Monday.');
    expect(cleanCaptureTranscript(
      'Call the merchant about the order, no wait call them Monday not today'
    )).toBe('Call the merchant about the order Monday.');
  });

  it('removes no-wait date residue without consuming the following act', () => {
    expect(cleanCaptureTranscript('Call the merchant about the order today, no wait Monday not today, then invoice Hobson Street Thursday'))
      .toBe('Call the merchant about the order Monday, then invoice Hobson Street Thursday.');
    expect(cleanCaptureTranscript('Call the merchant about the order, no wait call them Monday not today'))
      .toBe('Call the merchant about the order Monday.');
  });

  it('removes speculative scratch-maybe residue and duplicated action leads', () => {
    expect(cleanCaptureTranscript("Maybe inspect the flashing later if there's time, scratch the maybe, definitely inspect the flashing"))
      .toBe('inspect the flashing.');
    expect(cleanCaptureTranscript('Remind ping Ben about the warranties'))
      .toBe('ping Ben about the warranties.');
    expect(cleanCaptureTranscript('Remind me to ping Ben about the warranties'))
      .toBe('Remind me to ping Ben about the warranties.');
  });

  it('normalizes only unambiguous spoken hour and meridiem forms', () => {
    expect(normalizeCaptureSpokenTimes('Call Jordan two pm and meet Sarah ten a.m.'))
      .toBe('Call Jordan 2 pm and meet Sarah 10 am');
    expect(normalizeCaptureSpokenTimes('two o’clock tomorrow')).toBe('two o’clock tomorrow');
  });

  it('fuzzy-normalizes a unique multiword workspace name, including a short final token', () => {
    expect(normalizeCaptureWorkspaceLexicon('Drive to Mellons Bae tomorrow', ['Mellons Bay']))
      .toBe('Drive to Mellons Bay tomorrow');
    expect(normalizeCaptureWorkspaceLexicon('Meet Hobsen Street', ['Hobson Street']))
      .toBe('Meet Hobson Street');
    expect(normalizeCaptureWorkspaceLexicon('Meet Hobsen Street', ['Hobson Street', 'Hobsen Street']))
      .toBe('Meet Hobsen Street');
  });

  it('keeps discourse boundaries and all act-order words through cleanup', () => {
    expect(cleanCaptureTranscript('Um call Ben, then also email Sarah before lunch, after the site visit'))
      .toBe('call Ben, then also email Sarah before lunch, after the site visit.');
  });

  it('learns a single in-session correction only when the replacement is a workspace lexicon term', () => {
    const correction = learnCaptureSpeechCorrection('Meet Hobsen Street', 'Meet Hobson Street', ['Hobson Street']);
    expect(correction).toEqual({ source: 'hobsen', target: 'Hobson' });
    expect(applyCaptureSpeechCorrections('Meet Hobsen tomorrow.', { hobsen: 'Hobson' }))
      .toBe('Meet Hobson tomorrow.');
    expect(learnCaptureSpeechCorrection('Meet Hobsen Street', 'Meet at Hobson Street', ['Hobson Street']))
      .toBeNull();
  });

  it('learns a typed review edit only when it looks like a spelling correction', () => {
    expect(learnCaptureSpeechCorrection(
      'Call Hendreson about the quote',
      'Call Henderson about the quote',
      ['Henderson'],
      { requireTypoShape: true },
    )).toEqual({ source: 'hendreson', target: 'Henderson' });

    // Ordinary rewording is not a correction, even when it names a known term.
    expect(learnCaptureSpeechCorrection(
      'Call Henderson about the quote',
      'Phone Henderson about the quote',
      ['Henderson'],
      { requireTypoShape: true },
    )).toBeNull();
    // A change too far from the known term is a different word, not a typo.
    expect(learnCaptureSpeechCorrection(
      'Call the client about it',
      'Call Henderson about it',
      ['Henderson'],
      { requireTypoShape: true },
    )).toBeNull();
    // A correction must land on a workspace term.
    expect(learnCaptureSpeechCorrection(
      'Call Hendreson about the quote',
      'Call Henderson about the quote',
      [],
      { requireTypoShape: true },
    )).toBeNull();
  });

  it('does not rewrite ordinary operational wording', () => {
    expect(cleanCaptureTranscript('Then call Ben before the delivery and after that inspect the site'))
      .toBe('Then call Ben before the delivery and after that inspect the site.');
  });
});
