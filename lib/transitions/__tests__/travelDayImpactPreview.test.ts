import { describe, expect, it } from 'vitest';
import { previewTravelDayChange, type TravelImpactSnapshot } from '@/lib/transitions/travelDayImpactPreview';

const source: TravelImpactSnapshot = {
  tripDayId: 'day-source', date: '2026-12-06', timeZone: 'Pacific/Auckland',
  dayStartMins: 480, dayEndMins: 1080, baseDriveMins: 12,
  stops: [
    { id: 'stop-a', title: 'First site', fixedTime: '09:00', durationMins: 30, driveMinsToNext: 20, sourceOrderIndex: 0, place: 'A' },
    { id: 'stop-b', title: 'Second site', fixedTime: '10:00', durationMins: 30, driveMinsToNext: null, sourceOrderIndex: 1, place: 'B' },
  ],
  meetings: [{ id: 'meeting-a', startAt: '2026-12-05T22:30:00.000Z', startTimeLocal: '11:30', durationMins: 30 }],
  dateOnlyJobs: [{ id: 'job-a', name: 'Riverside', scheduledDate: '2026-12-06' }],
};
const destination: TravelImpactSnapshot = {
  tripDayId: 'day-target', date: '2026-12-07', timeZone: 'Pacific/Auckland',
  dayStartMins: 480, dayEndMins: 1080, baseDriveMins: 18,
  stops: [{ id: 'stop-c', title: 'Third site', fixedTime: '09:30', durationMins: 45, driveMinsToNext: null, sourceOrderIndex: 0, place: 'C' }],
  meetings: [],
  dateOnlyJobs: [{ id: 'job-b', name: 'Harbour', scheduledDate: '2026-12-07' }],
};

describe('Trip-local transition impact preview', () => {
  it('previews a fixed stop create without mutating the saved itinerary', () => {
    const result = previewTravelDayChange([source], {
      operation: 'create', targetTripDayId: 'day-source', proposalId: 'new-stop',
      title: 'Supplier pickup', fixedTime: '09:45', durationMins: 20, place: 'Depot',
    });
    expect(result.authority).toBe('preview_only');
    expect(result.persistedRecordsChanged).toBe(false);
    expect(result.days[0].sequence.map((item) => item.id)).toContain('preview:new-stop');
    expect(result.days[0].dateOnlyJobs).toEqual(source.dateOnlyJobs);
    expect(source.stops.map((item) => item.id)).toEqual(['stop-a', 'stop-b']);
  });

  it('assesses both source and destination for a cross-day move and invalidates affected route legs', () => {
    const result = previewTravelDayChange([source, destination], {
      operation: 'move', sourceTripDayId: 'day-source', targetTripDayId: 'day-target', activityId: 'stop-a',
    });
    expect(result.days).toHaveLength(2);
    expect(result.days.find((day) => day.tripDayId === 'day-source')?.sequence.map((item) => item.id)).toEqual(['stop-b']);
    expect(result.days.find((day) => day.tripDayId === 'day-target')?.sequence.map((item) => item.id)).toEqual(['stop-c', 'stop-a']);
    expect(result.days.find((day) => day.tripDayId === 'day-source')?.dateOnlyJobs).toEqual(source.dateOnlyJobs);
    expect(result.days.find((day) => day.tripDayId === 'day-target')?.dateOnlyJobs).toEqual(destination.dateOnlyJobs);
    expect(result.note).toContain('Date-only Jobs remain date-only');
  });

  it('previews itinerary reordering and preserves an explicit zero-minute drive leg', () => {
    const result = previewTravelDayChange([source], {
      operation: 'update', targetTripDayId: 'day-source', activityId: 'stop-b',
      orderIndex: 0, driveMinsToNext: 0,
    });
    expect(result.days[0].sequence.map((item) => item.id)).toEqual(['stop-b', 'stop-a']);
    expect(result.authority).toBe('preview_only');
    expect(result.persistedRecordsChanged).toBe(false);
  });

  it('rejects cross-trip or missing-activity moves instead of approximating them', () => {
    expect(() => previewTravelDayChange([source], {
      operation: 'move', sourceTripDayId: 'day-source', targetTripDayId: 'missing', activityId: 'stop-a',
    })).toThrow();
    expect(() => previewTravelDayChange([source, destination], {
      operation: 'move', sourceTripDayId: 'day-source', targetTripDayId: 'day-target', activityId: 'missing',
    })).toThrow();
  });
});
