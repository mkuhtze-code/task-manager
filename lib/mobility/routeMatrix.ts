import { routeEvidenceFromGoogleMatrix, type RouteEvidence } from '@/lib/routing/routeEvidence';
export type MobilityCoordinate = { id: string; lat: number; lng: number; label?: string };
export type MobilityMatrixResult = {
  fromId: string; toId: string; durationMins: number | null; staticDurationMins: number | null;
  distanceMeters: number | null; status: 'ok' | 'no_route' | 'error';
  source: 'traffic_aware'; calculatedAt: string; evidence: RouteEvidence;
};
export function validateMobilityLocations(value: unknown): MobilityCoordinate[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 10) throw new Error('Supply between 2 and 10 located stops.');
  const ids = new Set<string>();
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object') throw new Error('Each stop must include a location.');
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 100 || ids.has(item.id)) throw new Error('Stop IDs must be unique, non-empty strings.');
    if (typeof item.lat !== 'number' || !Number.isFinite(item.lat) || item.lat < -90 || item.lat > 90 ||
        typeof item.lng !== 'number' || !Number.isFinite(item.lng) || item.lng < -180 || item.lng > 180) {
      throw new Error('Each stop must have valid latitude and longitude.');
    }
    ids.add(item.id);
    return { id: item.id, lat: item.lat, lng: item.lng, ...(typeof item.label === 'string' ? { label: item.label.slice(0,120) } : {}) };
  });
}
export function buildGoogleRouteMatrixPayload(locations: MobilityCoordinate[], departureAt?: string) {
  return {
    origins: locations.map((point) => ({ waypoint: { location: { latLng: { latitude: point.lat, longitude: point.lng } } } })),
    destinations: locations.map((point) => ({ waypoint: { location: { latLng: { latitude: point.lat, longitude: point.lng } } } })),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
    ...(departureAt ? { departureTime: departureAt } : {}),
  };
}
export function normalizeGoogleRouteMatrix(elements: unknown, locations: MobilityCoordinate[], calculatedAt: string, departureAt: string | null = null): MobilityMatrixResult[] {
  if (!Array.isArray(elements)) throw new Error('Route provider returned an invalid matrix.');
  return elements.map((raw) => {
    const item = raw as Record<string, unknown>;
    const from = locations[Number(item.originIndex)];
    const to = locations[Number(item.destinationIndex)];
    if (!from || !to) throw new Error('Route provider returned an out-of-range matrix index.');
    const status: MobilityMatrixResult['status'] = item.condition === 'ROUTE_EXISTS' ? 'ok' : item.condition === 'ROUTE_NOT_FOUND' ? 'no_route' : 'error';
    const durationSeconds = typeof item.duration === 'string' ? Number(item.duration.replace(/s$/, '')) : Number.NaN;
    const staticSeconds = typeof item.staticDuration === 'string' ? Number(item.staticDuration.replace(/s$/, '')) : Number.NaN;
    const durationMins = status === 'ok' && Number.isFinite(durationSeconds) && durationSeconds >= 0 ? Math.ceil(durationSeconds/60) : null;
    const staticDurationMins = status === 'ok' && Number.isFinite(staticSeconds) && staticSeconds >= 0 ? Math.ceil(staticSeconds/60) : null;
    const distanceMeters = status === 'ok' && typeof item.distanceMeters === 'number' && Number.isFinite(item.distanceMeters) && item.distanceMeters >= 0 ? item.distanceMeters : null;
    return {
      fromId: from.id, toId: to.id,
      durationMins, staticDurationMins, distanceMeters,
      status, source: 'traffic_aware' as const, calculatedAt,
      evidence: routeEvidenceFromGoogleMatrix({ durationMins, baselineDurationMins: staticDurationMins, distanceMeters, departureAt, calculatedAt }),
    };
  }).filter((leg) => leg.fromId !== leg.toId);
}
