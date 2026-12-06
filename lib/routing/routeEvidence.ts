export type RouteEstimateSource = 'traffic_aware' | 'baseline' | 'manual';
export type RouteEstimateStatus = 'available' | 'unknown';
export type RouteEstimateProvider = 'google_routes' | 'google_route_matrix' | 'user';

export type RouteEvidence = {
  status: RouteEstimateStatus;
  source: RouteEstimateSource | 'unknown';
  provider: RouteEstimateProvider | 'unknown';
  durationMins: number | null;
  baselineDurationMins: number | null;
  distanceMeters: number | null;
  departureAt: string | null;
  calculatedAt: string | null;
  reason: string | null;
};

export type LocatedRoutePoint = { lat: number; lng: number };
export type GoogleDriveRouteResult = {
  durationMins: number;
  baselineDurationMins: number | null;
  distanceMeters: number | null;
  encodedPolyline: string | null;
  departureAt: string | null;
  calculatedAt: string;
  provider: 'google_routes';
  source: 'traffic_aware';
};

export function unknownRouteEvidence(reason: string): RouteEvidence {
  return {
    status: 'unknown', source: 'unknown', provider: 'unknown',
    durationMins: null, baselineDurationMins: null, distanceMeters: null,
    departureAt: null, calculatedAt: null, reason,
  };
}

export function manualRouteEvidence(durationMins: number): RouteEvidence {
  if (!Number.isInteger(durationMins) || durationMins < 0 || durationMins > 1440) {
    throw new Error('Manual route estimate must be an integer from 0 to 1440 minutes.');
  }
  return {
    status: 'available', source: 'manual', provider: 'user',
    durationMins, baselineDurationMins: null, distanceMeters: null,
    departureAt: null, calculatedAt: null, reason: 'User-supplied estimate; not provider verified.',
  };
}

export function routeEvidenceFromGoogleMatrix(input: {
  durationMins: number | null;
  baselineDurationMins: number | null;
  distanceMeters: number | null;
  departureAt: string | null;
  calculatedAt: string;
}): RouteEvidence {
  if (input.durationMins === null || !Number.isFinite(input.durationMins) || input.durationMins < 0) {
    return unknownRouteEvidence('The route provider did not return a usable duration.');
  }
  return {
    status: 'available', source: 'traffic_aware', provider: 'google_route_matrix',
    durationMins: input.durationMins,
    baselineDurationMins: input.baselineDurationMins,
    distanceMeters: input.distanceMeters,
    departureAt: input.departureAt,
    calculatedAt: input.calculatedAt,
    reason: null,
  };
}

function validPoint(point: LocatedRoutePoint): boolean {
  return Number.isFinite(point.lat) && point.lat >= -90 && point.lat <= 90 &&
    Number.isFinite(point.lng) && point.lng >= -180 && point.lng <= 180;
}

/** Shared, bounded Google Routes request used by Trip and recovery operations. */
export async function computeGoogleDriveRoute(input: {
  origin: LocatedRoutePoint;
  destination: LocatedRoutePoint;
  departureAt?: string | null;
  apiKey?: string | null;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}): Promise<GoogleDriveRouteResult | null> {
  if (!validPoint(input.origin) || !validPoint(input.destination)) {
    throw new Error('Valid origin and destination coordinates are required.');
  }
  if (input.departureAt && !Number.isFinite(Date.parse(input.departureAt))) {
    throw new Error('Route departure time must be a valid timestamp.');
  }
  const apiKey = input.apiKey ?? process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error('Google Routes is not configured.');
  const request = input.fetcher ?? fetch;
  const departureAt = input.departureAt ? new Date(input.departureAt).toISOString() : null;
  const response = await request('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    signal: AbortSignal.timeout(input.timeoutMs ?? 12000),
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: input.origin.lat, longitude: input.origin.lng } } },
      destination: { location: { latLng: { latitude: input.destination.lat, longitude: input.destination.lng } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      ...(departureAt ? { departureTime: departureAt } : {}),
      polylineQuality: 'HIGH',
    }),
  });
  if (!response.ok) throw new Error(`Google Routes returned HTTP ${response.status}.`);
  let payload: { routes?: Array<{ duration?: string; staticDuration?: string; distanceMeters?: number; polyline?: { encodedPolyline?: string } }> };
  try {
    payload = await response.json();
  } catch {
    throw new Error('Google Routes returned an unreadable response.');
  }
  const route = payload.routes?.[0];
  if (!route?.duration) return null;
  const seconds = Number(route.duration.replace(/s$/, ''));
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Google Routes returned an invalid duration.');
  const staticSeconds = route.staticDuration ? Number(route.staticDuration.replace(/s$/, '')) : Number.NaN;
  return {
    durationMins: Math.ceil(seconds / 60),
    baselineDurationMins: Number.isFinite(staticSeconds) && staticSeconds >= 0 ? Math.ceil(staticSeconds / 60) : null,
    distanceMeters: typeof route.distanceMeters === 'number' && Number.isFinite(route.distanceMeters) && route.distanceMeters >= 0 ? route.distanceMeters : null,
    encodedPolyline: route.polyline?.encodedPolyline ?? null,
    departureAt,
    calculatedAt: new Date().toISOString(),
    provider: 'google_routes',
    source: 'traffic_aware',
  };
}

export function routeEvidenceFromGoogleRoutes(route: GoogleDriveRouteResult): RouteEvidence {
  return {
    status: 'available', source: route.source, provider: route.provider,
    durationMins: route.durationMins, baselineDurationMins: route.baselineDurationMins,
    distanceMeters: route.distanceMeters, departureAt: route.departureAt,
    calculatedAt: route.calculatedAt, reason: null,
  };
}
