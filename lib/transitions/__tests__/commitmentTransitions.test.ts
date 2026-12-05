import { describe, expect, it } from 'vitest';
import { assessCommitmentTransitions } from '@/lib/transitions/commitmentTransitions';

describe('shared commitment transition assessment', () => {
  it('assesses a known base-to-first-commitment transition', () => {
    const [transition] = assessCommitmentTransitions({
      dayStartMins: 8 * 60,
      items: [{
        id: 'site-a',
        kind: 'travel_stop',
        fixedStartMins: 9 * 60,
        durationMins: 45,
        incomingTravelMins: 30,
        evidenceSource: 'saved_itinerary',
      }],
    });

    expect(transition).toMatchObject({
      id: 'day-base->site-a',
      from: { id: 'day-base', kind: 'base' },
      to: { id: 'site-a', kind: 'travel_stop' },
      evidence: { status: 'known', source: 'saved_itinerary', durationMins: 30 },
      requiredMins: 30,
      availableMins: 60,
      slackMins: 30,
      status: 'clear',
    });
  });

  it('includes the previous commitment duration when assessing the next transition', () => {
    const transitions = assessCommitmentTransitions({
      dayStartMins: 8 * 60,
      items: [
        { id: 'meeting-a', kind: 'meeting', fixedStartMins: 9 * 60, durationMins: 60, incomingTravelMins: 15 },
        { id: 'job-b', kind: 'job', fixedStartMins: 10 * 60 + 15, durationMins: 90, incomingTravelMins: 30 },
      ],
    });

    expect(transitions[1]).toMatchObject({
      id: 'meeting-a->job-b',
      requiredMins: 30,
      availableMins: 15,
      slackMins: -15,
      status: 'conflict',
    });
  });

  it('distinguishes tight transitions from clear transitions', () => {
    const [transition] = assessCommitmentTransitions({
      dayStartMins: 8 * 60,
      items: [{
        id: 'inspection',
        kind: 'meeting',
        fixedStartMins: 8 * 60 + 30,
        durationMins: 30,
        incomingTravelMins: 25,
      }],
    });
    expect(transition.slackMins).toBe(5);
    expect(transition.status).toBe('tight');
  });

  it('keeps missing route evidence unknown rather than treating it as zero', () => {
    const [transition] = assessCommitmentTransitions({
      dayStartMins: 8 * 60,
      items: [{
        id: 'booking',
        kind: 'calendar',
        fixedStartMins: 9 * 60,
        durationMins: 30,
        incomingTravelMins: null,
      }],
    });

    expect(transition.evidence).toEqual({ status: 'unknown', source: 'unknown', durationMins: null });
    expect(transition.requiredMins).toBeNull();
    expect(transition.status).toBe('unverifiable');
  });

  it('does not invent a schedule gap around flexible commitments', () => {
    const transitions = assessCommitmentTransitions({
      dayStartMins: 8 * 60,
      items: [
        { id: 'flexible-stop', kind: 'travel_stop', fixedStartMins: null, durationMins: 45, incomingTravelMins: 10 },
        { id: 'fixed-meeting', kind: 'meeting', fixedStartMins: 11 * 60, durationMins: 30, incomingTravelMins: null },
      ],
    });

    expect(transitions[0].availableMins).toBeNull();
    expect(transitions[0].status).toBe('unverifiable');
    expect(transitions[1].availableMins).toBeNull();
    expect(transitions[1].status).toBe('unverifiable');
  });

  it('allows an explicit tightness threshold and preserves zero-minute known evidence', () => {
    const [transition] = assessCommitmentTransitions({
      dayStartMins: 8 * 60,
      tightThresholdMins: 5,
      items: [{
        id: 'remote-call',
        kind: 'meeting',
        fixedStartMins: 8 * 60 + 5,
        durationMins: 15,
        incomingTravelMins: 0,
        evidenceSource: 'manual',
      }],
    });

    expect(transition.evidence).toMatchObject({ status: 'known', source: 'manual', durationMins: 0 });
    expect(transition.status).toBe('tight');
  });
});
