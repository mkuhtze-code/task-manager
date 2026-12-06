import { describe, expect, it, vi } from 'vitest';
import {
  computeGoogleDriveRoute,
  manualRouteEvidence,
  routeEvidenceFromGoogleMatrix,
  routeEvidenceFromGoogleRoutes,
  unknownRouteEvidence,
} from '../routeEvidence';

describe('shared route evidence', () => {
  it('keeps unavailable route evidence explicitly unknown', () => {
    expect(unknownRouteEvidence('provider unavailable')).toMatchObject({
      status: 'unknown', source: 'unknown', durationMins: null, reason: 'provider unavailable',
    });
  });

  it('marks manual estimates as user supplied rather than provider verified', () => {
    expect(manualRouteEvidence(24)).toMatchObject({
      status: 'available', source: 'manual', provider: 'user', durationMins: 24,
    });
    expect(() => manualRouteEvidence(-1)).toThrow();
  });

  it('normalizes matrix evidence without losing departure or baseline context', () => {
    expect(routeEvidenceFromGoogleMatrix({
      durationMins: 18, baselineDurationMins: 12, distanceMeters: 9000,
      departureAt: '2026-12-07T08:00:00+13:00', calculatedAt: '2026-12-06T20:00:00Z',
    })).toMatchObject({
      status: 'available', source: 'traffic_aware', provider: 'google_route_matrix',
      durationMins: 18, baselineDurationMins: 12, distanceMeters: 9000,
      departureAt: '2026-12-07T08:00:00+13:00',
    });
    expect(routeEvidenceFromGoogleMatrix({
      durationMins: null, baselineDurationMins: null, distanceMeters: null,
      departureAt: null, calculatedAt: '2026-12-06T20:00:00Z',
    }).status).toBe('unknown');
  });

  it('uses the shared traffic-aware provider request and normalizes route details', async () => {
    const departureAt = '2026-12-06T19:00:00Z';
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
        departureTime: new Date(departureAt).toISOString(),
      });
      return new Response(JSON.stringify({ routes: [{
        duration: '901s', staticDuration: '721s', distanceMeters: 12000,
        polyline: { encodedPolyline: 'abc123' },
      }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await computeGoogleDriveRoute({
      origin: { lat: -36.8, lng: 174.7 }, destination: { lat: -36.9, lng: 174.8 },
      departureAt, apiKey: 'test-key', fetcher,
    });
    expect(result).toMatchObject({
      durationMins: 16, baselineDurationMins: 13, distanceMeters: 12000,
      encodedPolyline: 'abc123', provider: 'google_routes', source: 'traffic_aware',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid coordinates, departure times, and provider failures', async () => {
    await expect(computeGoogleDriveRoute({
      origin: { lat: 91, lng: 0 }, destination: { lat: 0, lng: 0 }, apiKey: 'x',
    })).rejects.toThrow('Valid origin');
    await expect(computeGoogleDriveRoute({
      origin: { lat: 0, lng: 0 }, destination: { lat: 1, lng: 1 },
      departureAt: 'not-a-date', apiKey: 'x',
    })).rejects.toThrow('departure time');
    const fetcher = vi.fn(async () => new Response('provider failure', { status: 503 })) as unknown as typeof fetch;
    await expect(computeGoogleDriveRoute({
      origin: { lat: 0, lng: 0 }, destination: { lat: 1, lng: 1 }, apiKey: 'x', fetcher,
    })).rejects.toThrow('HTTP 503');
  });

  it('produces a persistence-ready Trip evidence envelope with provider provenance', () => {
    const evidence = routeEvidenceFromGoogleRoutes({
      durationMins: 22, baselineDurationMins: 16, distanceMeters: 14500,
      encodedPolyline: 'trip-polyline', departureAt: '2026-12-07T08:00:00+13:00',
      calculatedAt: '2026-12-06T20:00:00.000Z', provider: 'google_routes', source: 'traffic_aware',
    });
    expect(evidence).toEqual({
      status: 'available', source: 'traffic_aware', provider: 'google_routes',
      durationMins: 22, baselineDurationMins: 16, distanceMeters: 14500,
      departureAt: '2026-12-07T08:00:00+13:00',
      calculatedAt: '2026-12-06T20:00:00.000Z', reason: null,
    });
  });

  it('returns unknown rather than fabricating a zero duration when no route is returned', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ routes: [] }), { status: 200 })) as unknown as typeof fetch;
    await expect(computeGoogleDriveRoute({
      origin: { lat: 0, lng: 0 }, destination: { lat: 1, lng: 1 }, apiKey: 'x', fetcher,
    })).resolves.toBeNull();
  });
});
