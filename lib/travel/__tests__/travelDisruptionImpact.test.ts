import { describe, expect, it } from 'vitest';
import { assessTravelDisruptionImpact, type DisruptionActivity } from '../travelDisruptionImpact';

const flight: DisruptionActivity = {
  id: 'flight-1', tripDayId: 'day-1', date: '2026-12-10', text: 'Flight to Wellington',
  orderIndex: 1, status: 'pending', timeType: 'fixed', fixedTime: '08:00',
};
const next: DisruptionActivity = {
  id: 'meeting-1', tripDayId: 'day-1', date: '2026-12-10', text: 'Client meeting',
  orderIndex: 2, status: 'pending', timeType: 'fixed', fixedTime: '12:00',
};

describe('Travel disruption impact', () => {
  it('flags cancellation without deleting the linked itinerary activity', () => {
    const result = assessTravelDisruptionImpact({ kind: 'cancellation', timeZone: 'Pacific/Auckland', linkedActivity: flight, itinerary: [flight, next] });
    expect(result.status).toBe('booking_cancelled');
    expect(result.itineraryChanged).toBe(false);
    expect(result.linkedActivityId).toBe('flight-1');
  });

  it('flags a revised arrival that overlaps the next fixed commitment', () => {
    const result = assessTravelDisruptionImpact({
      kind: 'delay', timeZone: 'Pacific/Auckland', linkedActivity: flight, itinerary: [flight, next],
      originalEndAt: '2026-12-09T22:00:00.000Z', revisedEndAt: '2026-12-10T00:30:00.000Z',
    });
    expect(result.status).toBe('conflict');
    expect(result.projectedWindowMins).toBeLessThanOrEqual(0);
  });

  it('marks a short connection window as tight and does not claim a route is verified', () => {
    const result = assessTravelDisruptionImpact({
      kind: 'delay', timeZone: 'Pacific/Auckland', linkedActivity: flight, itinerary: [flight, next],
      originalEndAt: '2026-12-09T21:00:00.000Z', revisedEndAt: '2026-12-09T22:40:00.000Z',
    });
    expect(result.status).toBe('tight');
    expect(result.routeEvidence).toBe('not_assessed');
  });

  it('does not assume the old arrival time when no revised time was supplied', () => {
    const result = assessTravelDisruptionImpact({
      kind: 'delay', timeZone: 'Pacific/Auckland', linkedActivity: flight, itinerary: [flight, next],
      originalEndAt: '2026-12-09T22:00:00.000Z',
    });
    expect(result.status).toBe('unknown');
    expect(result.projectedWindowMins).toBeNull();
  });

  it('keeps unlinked disruption evidence separate from the itinerary', () => {
    const result = assessTravelDisruptionImpact({ kind: 'weather', timeZone: 'Pacific/Auckland', linkedActivity: null, itinerary: [] });
    expect(result.status).toBe('no_linked_activity');
    expect(result.itineraryChanged).toBe(false);
  });
});
