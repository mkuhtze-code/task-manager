import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  claudeAuth: vi.fn(),
  verifyUser: vi.fn(),
  rateLimit: vi.fn(),
  assess: vi.fn(),
}));

vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...a: unknown[]) => m.claudeAuth(...a) }));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...a: unknown[]) => m.verifyUser(...a) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: (...a: unknown[]) => m.rateLimit(...a) }));
vi.mock('@/lib/mobility/dailyAssessment', () => ({ assessDailyMobilityDay: (...a: unknown[]) => m.assess(...a) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (result: unknown) => {
    const q: any = {
      select: vi.fn(() => q),
      eq: vi.fn(() => q),
      neq: vi.fn(() => q),
      gte: vi.fn(() => q),
      gt: vi.fn(() => q),
      lt: vi.fn(() => q),
      maybeSingle: vi.fn(() => Promise.resolve({ data: result, error: null })),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: result && typeof result === 'object' && 'timezone' in (result as object) ? result : result ? [result] : [], error: null }).then(resolve),
    };
    return q;
  };
  return {
    supabaseAdmin: {
      from: vi.fn((table: string) => chain(
        table === 'user_settings'
          ? { timezone: 'Pacific/Auckland', work_start: '08:00', home_lat: null, home_lng: null, work_lat: null, work_lng: null }
          : table === 'jobs' ? [] : null,
      )),
    },
  };
});

import { GET } from '@/app/api/mobility/day-assessment/route';

describe('mobility day assessment auth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.claudeAuth.mockResolvedValue({ ok: true, userId: 'user-oauth', scopes: ['today:read'], authMethod: 'oauth' });
    m.verifyUser.mockResolvedValue({ ok: false, error: 'OAuth client tokens are only accepted by the Dokkit MCP endpoint.', status: 403 });
    m.rateLimit.mockResolvedValue({ allowed: true });
    m.assess.mockReturnValue({ day: '2026-12-21', timeZone: 'Pacific/Auckland', home: null, office: null, stops: [] });
  });

  it('D7: accepts a verified OAuth machine token instead of rejecting it in verifyUser', async () => {
    const response = await GET(new NextRequest('https://dokkit.space/app/api/mobility/day-assessment?date=2026-12-21', {
      headers: { authorization: 'Bearer oauth-token' },
    }));
    expect(response.status).toBe(200);
    expect(m.claudeAuth).toHaveBeenCalledWith(expect.anything(), 'today:read');
    expect(m.verifyUser).not.toHaveBeenCalled();
    const body = await response.json();
    expect(body.assessment.day).toBe('2026-12-21');
  });
});
