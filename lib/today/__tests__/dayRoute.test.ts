import { describe, expect, it } from 'vitest';
import { deriveTodayRoute, hasRealAddress } from '@/lib/today/dayRoute';
import type { Task } from '@/lib/taskTypes';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    text: 'Site visit',
    status: 'pending',
    source: 'planned',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    order_index: 0,
    created_at: '2026-12-05T00:00:00.000Z',
    due_date: null,
    surface_date: '2026-12-05',
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    time_role: 'act',
    ...overrides,
  } as Task;
}

const baseInput = {
  visibleTasks: [] as Task[],
  orderedTasks: [] as Task[],
  geoAware: false,
  driveFromBaseMins: 0,
  gpsCoords: null,
  currentBase: { coords: null, label: null },
  basePolyline: null,
  isRouteStop: () => false,
};

describe('Today map stops', () => {
  it('includes a meeting with a location as a map stop', () => {
    const route = deriveTodayRoute({
      ...baseInput,
      orderedTasks: [makeTask({ id: 'task-1', text: 'Call supplier' })],
      commitmentStops: [
        {
          id: 'meeting-in-laws',
          text: 'In-Laws',
          location_text: '146B Sunset Road, Unsworth Heights, Auckland 0632, New Zealand',
          lat: -36.75,
          lng: 174.73,
          start_at: '2026-12-05T10:00:00',
          all_day: false,
        },
      ],
    });
    expect(route.mapActivities.map((stop) => stop.id)).toEqual(['meeting-in-laws']);
    expect(route.mapActivities[0].location_text).toContain('146B Sunset Road');
  });

  it('includes an all-day meeting with an address and places it first', () => {
    const route = deriveTodayRoute({
      ...baseInput,
      orderedTasks: [
        makeTask({ id: 'task-1', text: 'Morning visit', intended_time: '09:00', location_text: '12 Oak Ave', lat: -36.8, lng: 174.7 }),
        makeTask({ id: 'task-2', text: 'Afternoon visit', intended_time: '14:00', location_text: '44 River Rd', lat: -36.82, lng: 174.72 }),
      ],
      commitmentStops: [
        {
          id: 'event-in-laws',
          text: 'In-Laws',
          location_text: '146B Sunset Road, Unsworth Heights, Auckland 0632, New Zealand',
          lat: null,
          lng: null,
          start_at: '2026-12-05T00:00:00',
          all_day: true,
        },
      ],
    });
    expect(route.mapActivities.map((stop) => stop.id)).toEqual(['event-in-laws', 'task-1', 'task-2']);
  });

  it('keeps Today order and inserts a timed meeting between timed tasks', () => {
    const route = deriveTodayRoute({
      ...baseInput,
      orderedTasks: [
        makeTask({ id: 'task-1', text: 'Morning visit', intended_time: '09:00', location_text: '12 Oak Ave', lat: -36.8, lng: 174.7 }),
        makeTask({ id: 'task-2', text: 'Afternoon visit', intended_time: '14:00', location_text: '44 River Rd', lat: -36.82, lng: 174.72 }),
      ],
      commitmentStops: [
        {
          id: 'meeting-1',
          text: 'Client review',
          location_text: '8 High St',
          lat: null,
          lng: null,
          start_at: '2026-12-05T10:30:00',
          all_day: false,
        },
      ],
    });
    expect(route.mapActivities.map((stop) => stop.id)).toEqual(['task-1', 'meeting-1', 'task-2']);
  });

  it('leaves out meetings and tasks that have no real address', () => {
    const route = deriveTodayRoute({
      ...baseInput,
      orderedTasks: [
        makeTask({ id: 'task-1', text: 'No place', location_text: '   ', lat: null, lng: null }),
        makeTask({ id: 'task-2', text: 'Located task', location_text: '12 Oak Ave', lat: null, lng: null }),
      ],
      commitmentStops: [
        { id: 'meeting-1', text: 'Call', location_text: null, lat: null, lng: null, start_at: null, all_day: false },
      ],
    });
    expect(route.mapActivities.map((stop) => stop.id)).toEqual(['task-2']);
  });

  it('returns no map stops when nothing has an address', () => {
    const route = deriveTodayRoute({
      ...baseInput,
      orderedTasks: [makeTask({ id: 'task-1', location_text: null, lat: null, lng: null })],
      commitmentStops: [{ id: 'meeting-1', text: 'Call', location_text: '', lat: null, lng: null }],
    });
    expect(route.mapActivities).toEqual([]);
  });

  it('treats real address text or coordinates as a real address', () => {
    expect(hasRealAddress({ location_text: '12 Oak Ave', lat: null, lng: null })).toBe(true);
    expect(hasRealAddress({ location_text: null, lat: -36.8, lng: 174.7 })).toBe(true);
    expect(hasRealAddress({ location_text: '  ', lat: null, lng: null })).toBe(false);
    expect(hasRealAddress({ location_text: null, lat: null, lng: null })).toBe(false);
  });
});
