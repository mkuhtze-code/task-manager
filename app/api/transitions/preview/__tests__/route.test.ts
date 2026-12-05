import { beforeEach, describe, expect, it, vi } from 'vitest';

const { readDay, previewWorkspaceDayChange } = vi.hoisted(() => ({
  readDay: vi.fn(),
  previewWorkspaceDayChange: vi.fn(),
}));

vi.mock('@/app/api/transitions/day/route', () => ({ GET: (...args: unknown[]) => readDay(...args) }));
vi.mock('@/lib/transitions/transitionImpactPreview', () => ({
  previewWorkspaceDayChange: (...args: unknown[]) => previewWorkspaceDayChange(...args),
}));

import { POST } from '@/app/api/transitions/preview/route';

describe('transition preview API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readDay.mockImplementation(async (request: Request) => {
      const date = new URL(request.url).searchParams.get('date') || '2026-12-05';
      return new Response(JSON.stringify({
        assessment: { day: date, timeZone: 'Pacific/Auckland', sequence: [], transitions: [] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    previewWorkspaceDayChange.mockReturnValue({ impacts: [], authority: 'preview_only' });
  });

  it('resolves absolute meeting times into the canonical workspace date and minute', async () => {
    const request = new Request('https://dokkit.space/app/api/transitions/preview', {
      method: 'POST',
      headers: { authorization: 'Bearer session', 'content-type': 'application/json' },
      body: JSON.stringify({
        change: {
          operation: 'update', targetId: 'meeting-1',
          startAt: '2026-12-05T21:30:00.000Z', durationMins: 45, place: 'Client office',
        },
      }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(readDay).toHaveBeenCalledTimes(2);
    const targetUrl = new URL(readDay.mock.calls[1][0].url);
    expect(targetUrl.searchParams.get('date')).toBe('2026-12-06');
    expect(previewWorkspaceDayChange).toHaveBeenCalledWith(
      expect.objectContaining({ day: '2026-12-06', timeZone: 'Pacific/Auckland' }),
      expect.objectContaining({ operation: 'update', targetId: 'meeting-1', startMinute: 630, durationMins: 45 }),
    );
  });

  it('rejects a caller-supplied date that disagrees with the workspace-local instant', async () => {
    const request = new Request('https://dokkit.space/app/api/transitions/preview', {
      method: 'POST',
      headers: { authorization: 'Bearer session', 'content-type': 'application/json' },
      body: JSON.stringify({
        date: '2026-12-05',
        change: { operation: 'update', targetId: 'meeting-1', startAt: '2026-12-05T21:30:00.000Z' },
      }),
    });
    const response = await POST(request);
    expect(response.status).toBe(400);
    expect(previewWorkspaceDayChange).not.toHaveBeenCalled();
  });
});
