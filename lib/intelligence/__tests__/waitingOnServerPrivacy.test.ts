import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceContext } from '@/lib/context/workspaceContext';

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: () => {
      const query: any = {};
      for (const method of ['select', 'eq', 'in', 'order', 'limit', 'gte', 'lte', 'is']) query[method] = vi.fn(() => query);
      query.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
      query.then = (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null });
      return query;
    },
    auth: { admin: { getUserById: vi.fn(async () => ({ data: { user: { id: 'owner-1', email: 'owner@example.com', user_metadata: { full_name: 'Owner' } } }, error: null })) } },
  },
}));

import { loadWaitingOn } from '@/lib/intelligence/waitingOnServer';

describe('waiting-on tool email privacy', () => {
  it('returns only email metadata, never the body or signature', async () => {
    const workspace = {
      schemaVersion: 1, provider: 'server.workspace_context', userId: 'owner-1', scope: 'base',
      day: '2026-12-21', today: '2026-12-21', timeZone: 'Pacific/Auckland', timeZoneSource: 'workspace',
      nowIso: '2026-12-21T00:00:00.000Z', capturedAt: '2026-12-21T00:00:00.000Z', status: 'available',
      freshness: { capturedAt: '2026-12-21T00:00:00.000Z', asOf: '2026-12-21' },
      localNow: { year: '2026', month: '12', day: '21', hour: '12', minute: '0' },
      domains: { tasks: { availability: 'available', source: 't', note: null }, jobs: { availability: 'available', source: 't', note: null } },
      issues: [],
      records: {
        settings: null, tasks: [], jobs: [], meetings: [], calendarEvents: [], focusTask: null,
        activeTrip: null, activeTravelDay: null, activeTravelStops: [], futureMeetings: [], futureCalendarEvents: [],
        trips: [], futureTrips: [], tripDays: [], futureTripDays: [], activities: [], futureActivities: [],
        durationHistory: [], savedPlaces: [], waitingItems: [], taskOffers: [], teamAssignments: [],
        inboundMessages: [{
          id: 'mail-1', from_address: 'builder@example.com', subject: 'Re: Quote',
          body_text: 'Hi owner, here is the quote.\n\nEmail and any attachments are confidential.\nKind regards, Outlast Roofing Ltd, 021 000 000',
          received_at: '2026-12-21T01:00:00.000Z', status: 'staged',
        }],
      },
    } as unknown as WorkspaceContext;
    const result = await loadWaitingOn('owner-1', {
      today: '2026-12-21', timeZone: 'Pacific/Auckland', workspaceContext: workspace,
    });
    expect(result.evidence?.replies).toHaveLength(1);
    const reply = result.evidence!.replies![0] as unknown as Record<string, unknown>;
    expect(reply).toMatchObject({ subject: 'Re: Quote', fromAddress: 'builder@example.com', receivedAt: '2026-12-21T01:00:00.000Z' });
    expect(reply).not.toHaveProperty('body');
    expect(JSON.stringify(result)).not.toContain('confidential');
  });
});
