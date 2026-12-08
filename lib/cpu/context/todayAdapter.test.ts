import { describe, expect, it } from 'vitest';
import { buildTodaySurfaceContextSnapshot } from './todayAdapter';
import type { Job } from '@/lib/jobTypes';
import type { Meeting, Task } from '@/lib/taskTypes';

describe('Today universal context adapter', () => {
  it('promotes the live Today ledger and preserves source completeness', () => {
    const snapshot = buildTodaySurfaceContextSnapshot({
      userId: 'user-1',
      date: '2026-12-09',
      timeZone: 'Pacific/Auckland',
      capturedAt: '2026-12-09T00:00:00.000Z',
      ready: true,
      tasks: [{
        id: 'task-1',
        text: 'Prepare site pack',
        status: 'pending',
        estimate_mins: 60,
        logged_mins: 15,
        surface_date: '2026-12-09',
        due_date: null,
        job_id: 'job-1',
        location_text: 'Auckland',
      }] as unknown as Task[],
      jobs: [{ id: 'job-1', name: 'Site A', location_text: 'Auckland' }] as unknown as Job[],
      meetings: [{
        id: 'meeting-1',
        text: 'Client review',
        start_time: '2026-12-09T01:00:00.000Z',
        duration_mins: 30,
        status: 'scheduled',
        job_id: 'job-1',
        location_text: null,
      }] as unknown as Meeting[],
      calendarEvents: [{
        id: 'event-1',
        title: 'Supplier delivery',
        start_at: '2026-12-09T02:00:00.000Z',
        end_at: '2026-12-09T02:30:00.000Z',
        all_day: false,
        location: 'Depot',
      }],
      travel: {
        tripId: 'trip-1',
        tripName: 'Site route',
        dayDate: '2026-12-09',
        stops: [{
          id: 'stop-1',
          text: 'Site A',
          status: 'pending',
          stop_kind: 'work',
          presence: 'fixed',
          estimate_mins: 45,
          fixed_time: '10:30',
          time_type: 'fixed',
          activity_type: 'stop',
          job_id: 'job-1',
          location_text: 'Auckland',
          order_index: 0,
        }],
      },
    });

    expect(snapshot.surface).toBe('today');
    expect(snapshot.timeZone).toBe('Pacific/Auckland');
    expect(snapshot.slices.tasks.items[0]).toMatchObject({
      id: 'task-1',
      status: 'open',
      remainingMins: 45,
      jobId: 'job-1',
    });
    expect(snapshot.slices.jobs.items[0].name).toBe('Site A');
    expect(snapshot.slices.meetings.items[0].text).toBe('Client review');
    expect(snapshot.slices.calendar.items[0].title).toBe('Supplier delivery');
    expect(snapshot.slices.travel.items[0].stops?.[0]).toMatchObject({
      id: 'stop-1',
      fixedTime: '10:30',
      timeType: 'fixed',
      stopKind: 'work',
      jobId: 'job-1',
    });
    expect(Object.values(snapshot.slices).every((slice) => slice.availability === 'available')).toBe(true);
  });

  it('does not claim complete context while Today is still loading', () => {
    const snapshot = buildTodaySurfaceContextSnapshot({
      userId: 'user-1',
      date: '2026-12-09',
      timeZone: null,
      ready: false,
      tasks: [],
      jobs: [],
      meetings: [],
      calendarEvents: [],
      travel: null,
    });

    expect(Object.values(snapshot.slices).every((slice) => slice.availability === 'partial')).toBe(true);
    expect(snapshot.slices.travel.knownCount).toBeNull();
    expect(snapshot.slices.jobs.knownCount).toBeNull();
    expect(Object.values(snapshot.slices).every((slice) => slice.provenance.completeness === 'partial')).toBe(true);
  });
});
