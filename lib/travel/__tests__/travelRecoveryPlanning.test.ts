import { describe, expect, it } from 'vitest';
import { assessTravelRecoveryOptions } from '../travelRecoveryPlanning';

const nextFixedAt = '2026-12-10T12:00:00.000Z';

describe('Travel recovery option assessment', () => {
  it('compares alternatives without choosing one', () => {
    const result = assessTravelRecoveryOptions([
      { id: 'late', label: 'Later flight', proposedArrivalAt: '2026-12-10T11:00:00.000Z', nextFixedAt, nextFixedTitle: 'Client meeting' },
      { id: 'early', label: 'Earlier flight', proposedArrivalAt: '2026-12-10T09:00:00.000Z', nextFixedAt, nextFixedTitle: 'Client meeting' },
    ]);
    expect(result.comparisonOrder).toEqual(['early', 'late']);
    expect(result.recommendation).toBeNull();
    expect(result.bookingMutation).toBe(false);
    expect(result.itineraryMutation).toBe(false);
  });

  it('flags an overlap as a conflict', () => {
    const result = assessTravelRecoveryOptions([{
      id: 'overlap', label: 'Delayed option', proposedArrivalAt: '2026-12-10T12:15:00.000Z',
      nextFixedAt, nextFixedTitle: 'Meeting',
    }]);
    expect(result.options[0].status).toBe('conflict');
    expect(result.options[0].availableWindowMins).toBe(-15);
  });

  it('uses a manual transfer estimate without claiming verified feasibility', () => {
    const result = assessTravelRecoveryOptions([{
      id: 'manual', label: 'Alternative', proposedArrivalAt: '2026-12-10T09:00:00.000Z',
      nextFixedAt, nextFixedTitle: 'Meeting', transferEstimateMins: 150,
    }]);
    expect(result.options[0].estimatedMarginMins).toBe(30);
    expect(result.options[0].status).toBe('tight');
    expect(result.routeEvidence).toBe('unverified');
    expect(result.options[0].transferEvidence).toMatchObject({ status: 'available', source: 'manual', provider: 'user', durationMins: 150 });
  });

  it('preserves provider, departure and baseline provenance for calculated transfers', () => {
    const result = assessTravelRecoveryOptions([{
      id: 'traffic', label: 'Traffic-aware option', proposedArrivalAt: '2026-12-10T09:00:00.000Z',
      nextFixedAt, nextFixedTitle: 'Meeting', calculatedTransferEstimateMins: 35,
      calculatedTransferEvidence: {
        status: 'available', source: 'traffic_aware', provider: 'google_routes',
        durationMins: 35, baselineDurationMins: 24, distanceMeters: 18000,
        departureAt: '2026-12-10T09:00:00.000Z', calculatedAt: '2026-12-10T08:30:00.000Z', reason: null,
      },
    }]);
    expect(result.options[0].transferEvidence).toMatchObject({
      status: 'available', source: 'traffic_aware', provider: 'google_routes',
      durationMins: 35, baselineDurationMins: 24, distanceMeters: 18000,
      departureAt: '2026-12-10T09:00:00.000Z',
    });
  });

  it('keeps missing timing unknown and rejects invalid transfer estimates', () => {
    const result = assessTravelRecoveryOptions([{
      id: 'unknown', label: 'Unconfirmed option', proposedArrivalAt: null,
      nextFixedAt, nextFixedTitle: 'Meeting',
    }]);
    expect(result.options[0].status).toBe('unknown');
    expect(() => assessTravelRecoveryOptions([{
      id: 'bad', label: 'Bad estimate', proposedArrivalAt: null, nextFixedAt,
      nextFixedTitle: 'Meeting', transferEstimateMins: -5,
    }])).toThrow(/transferEstimateMins/);
  });

  it('accepts only HTTPS booking links and never performs a booking action', () => {
    const result = assessTravelRecoveryOptions([
      { id: 'safe', label: 'Provider option', proposedArrivalAt: null, nextFixedAt, nextFixedTitle: 'Meeting', bookingUrl: 'https://provider.example/rebook' },
      { id: 'unsafe', label: 'Unsafe link', proposedArrivalAt: null, nextFixedAt, nextFixedTitle: 'Meeting', bookingUrl: 'javascript:alert(1)' },
    ]);
    expect(result.options[0].bookingUrl).toBe('https://provider.example/rebook');
    expect(result.options[0].bookingAction).toBe('external_review_only');
    expect(result.options[1].bookingUrl).toBeNull();
    expect(result.options[1].bookingAction).toBe('none');
  });

  it('rejects duplicate option IDs and more than twenty alternatives', () => {
    const option = { id: 'same', label: 'Option', proposedArrivalAt: null, nextFixedAt, nextFixedTitle: 'Meeting' };
    expect(() => assessTravelRecoveryOptions([option, option])).toThrow(/unique/);
    expect(() => assessTravelRecoveryOptions(Array.from({ length: 21 }, (_, i) => ({ ...option, id: String(i) })))).toThrow(/20/);
  });
});
