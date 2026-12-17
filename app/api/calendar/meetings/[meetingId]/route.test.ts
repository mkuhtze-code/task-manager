import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  listMeetingCalendarState: vi.fn(),
  pushMeetingToGoogle: vi.fn(),
  updateGoogleFromDokkit: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verifyUser(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseFeature: async () => ({ ok: true }) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock('@/lib/logError', () => ({ logError: async () => {} }));
vi.mock('@/lib/calendar/meetingCalendar', () => ({
  listMeetingCalendarState: (...args: unknown[]) => mocks.listMeetingCalendarState(...args),
  pushMeetingToGoogle: (...args: unknown[]) => mocks.pushMeetingToGoogle(...args),
  updateGoogleFromDokkit: (...args: unknown[]) => mocks.updateGoogleFromDokkit(...args),
}));

import { GET, POST } from './route';

const params = { params: Promise.resolve({ meetingId: 'meeting-1' }) };

function post(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/calendar/meetings/meeting-1', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('meeting calendar route ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
  });

  it('always reads state for the signed-in user', async () => {
    mocks.listMeetingCalendarState.mockResolvedValue({ calendars: [], link: null, pendingReview: null });
    const response = await GET(new NextRequest('https://dokkit.space/app/api/calendar/meetings/meeting-1'), params);
    expect(response.status).toBe(200);
    expect(mocks.listMeetingCalendarState).toHaveBeenCalledWith('user-1', 'meeting-1');
  });

  it('returns a conflict instead of overwriting Google when Google changed first', async () => {
    mocks.pushMeetingToGoogle.mockResolvedValue({
      status: 'conflict',
      review: { id: 'review-1', state: 'pending' },
    });
    const response = await POST(post({ action: 'push', calendarId: 'cal-1' }), params);
    const body = await response.json();
    expect(response.status).toBe(409);
    expect(body.conflict).toBe(true);
    expect(body.review.id).toBe('review-1');
  });

  it('never returns the provider event id or tokens in a push response', async () => {
    mocks.pushMeetingToGoogle.mockResolvedValue({
      status: 'linked',
      link: { id: 'link-1', provider_event_id: 'google-secret-id', provider_calendar_id: 'owner@example.com', access_token: 'never' },
    });
    const response = await POST(post({ action: 'push', calendarId: 'cal-1' }), params);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(JSON.stringify(body)).not.toContain('google-secret-id');
    expect(JSON.stringify(body)).not.toContain('never');
  });

  it('rejects an unknown action', async () => {
    const response = await POST(post({ action: 'delete_google' }), params);
    expect(response.status).toBe(400);
    expect(mocks.pushMeetingToGoogle).not.toHaveBeenCalled();
  });
});
