import { describe, expect, it } from 'vitest';
import { projectCommitments } from '@/lib/commitments/project';

describe('projectCommitments', () => {
  it('projects Dokkit appointments without changing source identity', () => {
    const [item] = projectCommitments({ meetings: [{
      id: 'meeting-1', text: 'Dentist', duration_mins: 45,
      start_time: '2026-12-05T01:00:00.000Z', source: 'claude',
      kind: 'appointment', job_id: null, location_text: 'Ponsonby',
    }] });
    expect(item).toMatchObject({
      id: 'meeting-meeting-1', recordId: 'meeting-1', origin: 'dokkit',
      kind: 'appointment', status: 'scheduled', title: 'Dentist',
      location: 'Ponsonby', href: '/meetings/meeting-1', editable: true,
    });
    expect(item.endAt).toBe('2026-12-05T01:45:00.000Z');
  });

  it('keeps unscheduled commitments visible without inventing a time', () => {
    const [item] = projectCommitments({ meetings: [{
      id: 'meeting-2', text: 'Call supplier', duration_mins: 20,
      start_time: null, source: 'manual', kind: 'call',
    }] });
    expect(item).toMatchObject({ kind: 'call', startAt: null, endAt: null, scheduled: false, editable: true });
  });

  it('does not duplicate legacy Outlook rows beside provider events', () => {
    const items = projectCommitments({
      meetings: [{
        id: 'legacy-outlook', text: 'Imported event', duration_mins: 30,
        start_time: '2026-12-05T01:00:00.000Z', source: 'outlook',
      }],
      calendarEvents: [{
        id: 'provider-event-1', title: 'Imported event',
        start_at: '2026-12-05T01:00:00.000Z', end_at: '2026-12-05T01:30:00.000Z',
        all_day: false, location: null, status: 'confirmed',
      }],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'event-provider-event-1', origin: 'calendar', editable: false });
  });

  it('preserves all-day, tentative and cancelled provider commitments', () => {
    const items = projectCommitments({ calendarEvents: [
      { id: 'all-day', title: 'Public holiday', start_at: '2026-12-05T00:00:00.000Z', end_at: '2026-12-06T00:00:00.000Z', all_day: true, location: null, status: 'confirmed' },
      { id: 'tentative', title: 'Hold', start_at: '2026-12-05T02:00:00.000Z', end_at: '2026-12-05T03:00:00.000Z', all_day: false, location: null, status: 'tentative' },
      { id: 'cancelled', title: 'Cancelled', start_at: '2026-12-05T04:00:00.000Z', end_at: '2026-12-05T05:00:00.000Z', all_day: false, location: null, status: 'cancelled' },
    ] });
    expect(items.map((item) => [item.id, item.status, item.allDay])).toEqual([
      ['event-all-day', 'scheduled', true], ['event-tentative', 'tentative', false], ['event-cancelled', 'cancelled', false],
    ]);
  });

  it('ignores invalid external time ranges', () => {
    expect(projectCommitments({ calendarEvents: [{
      id: 'invalid', title: 'Invalid', start_at: 'not-a-date',
      end_at: '2026-12-05T01:00:00.000Z', all_day: false, location: null, status: 'confirmed',
    }] })).toEqual([]);
  });
});
