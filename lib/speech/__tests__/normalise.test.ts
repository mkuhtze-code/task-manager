import { describe, expect, it } from 'vitest';
import {
  normaliseSpeech,
  stripFillers,
  applySpokenPunctuation,
  detectCorrections,
  expandSpokenNumbers,
  extractTemporals,
} from '../normalise';

describe('stripFillers', () => {
  it('removes um/uh without destroying meaning', () => {
    const { text, removed } = stripFillers('Um, I need to, uh, call John tomorrow.');
    expect(text.toLowerCase()).toContain('call john tomorrow');
    expect(removed.some((r) => /um|uh/i.test(r))).toBe(true);
  });

  it('does not strip meaningful like after I', () => {
    const { text } = stripFillers('I like the Henderson job');
    expect(text.toLowerCase()).toContain('like');
  });
});

describe('spoken punctuation', () => {
  it('maps comma / period / question mark', () => {
    const { text, hits } = applySpokenPunctuation(
      "Send Mike a message comma I'll call him tomorrow period"
    );
    expect(text).toMatch(/message,/i);
    expect(text).toMatch(/tomorrow\./i);
    expect(hits.length).toBeGreaterThanOrEqual(2);
  });
});

describe('corrections / backtracking', () => {
  it('Call John tomorrow, actually Friday', () => {
    const { text, corrections } = detectCorrections('Call John tomorrow, actually Friday.');
    expect(corrections.length).toBeGreaterThanOrEqual(1);
    expect(corrections[0].correctedRaw.toLowerCase()).toContain('friday');
    expect(text.toLowerCase()).toContain('friday');
  });

  it('Meet Sarah at three, no, four', () => {
    const { text, corrections } = detectCorrections('Meet Sarah at three, no, four.');
    expect(corrections.length).toBeGreaterThanOrEqual(1);
    expect(text.toLowerCase()).toMatch(/four/);
  });

  it('keeps one determiner when a corrected value starts with one', () => {
    const { text } = detectCorrections(
      'Drop the keys at the hotel near the station—no, the one by the museum.'
    );
    expect(text).toBe('Drop the keys at the hotel by the museum.');
  });

  it('preserves a weekday correction expressed as no wait', () => {
    const { text, corrections } = detectCorrections(
      'Email Alex on Wednesday, no wait, Thursday. Call Sam at 3pm.'
    );
    expect(text).toBe('Email Alex on Thursday. Call Sam at 3pm.');
    expect(corrections).toEqual(expect.arrayContaining([
      expect.objectContaining({
        marker: 'no',
        originalRaw: 'Wednesday',
        correctedRaw: 'Thursday',
        facet: 'date',
      }),
    ]));
  });

  it('does not mistake ordinary negation or reported refusal for a correction', () => {
    const examples = [
      'There is no meeting on the calendar.',
      'I do not want to reschedule that.',
      'Not sure if Sarah is free.',
      'I am not going to the site today.',
      'Please note: no access until after lunch.',
      'The client said maybe not next week.',
      'We have no more room in the van.',
      'No, wait — that is still not a correction of a prior entity.',
      'The job is not for Henderson Roofing.',
      'Do not create a task for that yet.',
      'I would rather not commit to a date.',
      'Call John if he says no about the deposit.',
      'Actually I am free — that is not correcting a prior task title.',
      'Make that a priority but do not change the address.',
    ];
    for (const example of examples) {
      expect(detectCorrections(example).corrections, example).toEqual([]);
    }
  });

  it('entity correction Henderson roof → extension', () => {
    const { text, corrections } = detectCorrections(
      'Create a job for Henderson roof — sorry, Henderson extension.'
    );
    expect(corrections).toEqual(expect.arrayContaining([
      expect.objectContaining({
        originalRaw: 'Henderson roof',
        correctedRaw: 'Henderson extension',
        facet: 'entity',
        confidence: 'high',
      }),
    ]));
    expect(text).toBe('Create a job for Henderson extension.');
  });

  it('keeps following temporal language outside the corrected entity', () => {
    const { text, corrections } = detectCorrections(
      'Create a new job for Henderson roof — sorry, Henderson extension tomorrow.'
    );
    expect(corrections).toEqual(expect.arrayContaining([
      expect.objectContaining({
        marker: 'sorry',
        originalRaw: 'Henderson roof',
        correctedRaw: 'Henderson extension',
        facet: 'entity',
        confidence: 'high',
      }),
    ]));
    expect(text).toBe('Create a new job for Henderson extension tomorrow.');
  });
});

describe('spoken numbers', () => {
  it('expands twenty five', () => {
    const { text, expansions } = expandSpokenNumbers('job twenty five');
    expect(text).toMatch(/25/);
    expect(expansions.length).toBeGreaterThan(0);
  });

  it('expands three thirty to clock', () => {
    const { text } = expandSpokenNumbers('Meet Sarah at three thirty');
    expect(text).toMatch(/3:30/);
  });
});

describe('temporals', () => {
  const today = '2026-10-02'; // Friday

  it('tomorrow', () => {
    const refs = extractTemporals('call John tomorrow', today);
    expect(refs.some((r) => r.kind === 'tomorrow' && r.resolvedDate === '2026-10-03')).toBe(true);
  });

  it('day after tomorrow', () => {
    const refs = extractTemporals('Do that the day after tomorrow.', today);
    expect(refs.some((r) => r.resolvedDate === '2026-10-04')).toBe(true);
  });

  it('vague sometime next week stays low confidence', () => {
    const refs = extractTemporals('Maybe sometime next week.', today);
    expect(refs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'vague',
        raw: 'sometime next week',
        resolvedDate: null,
        confidence: 'low',
      }),
    ]));
    expect(refs.some((r) => r.kind === 'relative_week')).toBe(false);
  });
});

describe('normaliseSpeech pipeline', () => {
  it('basic call John tomorrow', () => {
    const r = normaliseSpeech('Call John tomorrow.');
    expect(r.normalisedText.toLowerCase()).toContain('call john tomorrow');
    expect(r.temporals.some((t) => t.kind === 'tomorrow')).toBe(true);
  });

  it('filler + correction', () => {
    const r = normaliseSpeech('Um, call John tomorrow, actually Friday.');
    expect(r.fillersRemoved.length).toBeGreaterThan(0);
    expect(r.corrections.length).toBeGreaterThan(0);
    expect(r.normalisedText.toLowerCase()).toContain('friday');
  });

  it('preserves corrected job identity and its date through the full pipeline', () => {
    const r = normaliseSpeech(
      'Create a new job for Henderson roof — sorry, Henderson extension tomorrow.',
      { todayIso: '2026-10-02' }
    );
    expect(r.normalisedText).toBe(
      'Create a new job for Henderson extension tomorrow.'
    );
    expect(r.corrections).toEqual(expect.arrayContaining([
      expect.objectContaining({
        originalRaw: 'Henderson roof',
        correctedRaw: 'Henderson extension',
        facet: 'entity',
        confidence: 'high',
      }),
    ]));
    expect(r.temporals).toEqual(expect.arrayContaining([
      expect.objectContaining({
        raw: 'tomorrow',
        kind: 'tomorrow',
        resolvedDate: '2026-10-03',
      }),
    ]));
  });

  it('preserves line breaks as independent capture boundaries', () => {
    const r = normaliseSpeech('Call Dana tomorrow at 9am\nOrder screws for Glade Place\nPick up flashing from Bunnings Albany');
    expect(r.normalisedText.split('\n')).toHaveLength(3);
    expect(r.normalisedText).toContain('Call Dana tomorrow at 9am');
    expect(r.normalisedText).toContain('Order screws for Glade Place');
  });

  it('empty speech', () => {
    const r = normaliseSpeech('   ');
    expect(r.normalisedText).toBe('');
    expect(r.confidence).toBe('low');
  });
});
