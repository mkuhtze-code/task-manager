import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { buildGoogleRouteMatrixPayload, normalizeGoogleRouteMatrix, validateMobilityLocations } from '@/lib/mobility/routeMatrix';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:mobility-route-matrix`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  let body: { locations?: unknown; departureAt?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }
  let locations;
  try { locations = validateMobilityLocations(body.locations); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid locations.' }, { status: 400 }); }
  let departureAt: string | undefined;
  if (body.departureAt !== undefined) {
    if (typeof body.departureAt !== 'string' || !Number.isFinite(Date.parse(body.departureAt))) {
      return NextResponse.json({ error: 'departureAt must be a valid ISO timestamp.' }, { status: 400 });
    }
    departureAt = new Date(body.departureAt).toISOString();
  }
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'Route calculation is not configured.' }, { status: 503 });
  const calculatedAt = new Date().toISOString();
  try {
    const response = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,staticDuration,distanceMeters,condition,status' },
      body: JSON.stringify(buildGoogleRouteMatrixPayload(locations, departureAt)),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error('[mobility.route-matrix] provider failure', response.status, detail.slice(0,500));
      return NextResponse.json({ error: 'Traffic-aware route calculation is temporarily unavailable.' }, { status: 502 });
    }
    const raw = await response.json();
    const legs = normalizeGoogleRouteMatrix(raw, locations, calculatedAt);
    return NextResponse.json({ legs, calculatedAt, source: 'google_routes_traffic_aware', readOnly: true });
  } catch (error) {
    console.error('[mobility.route-matrix] request failed', error);
    return NextResponse.json({ error: 'Traffic-aware route calculation is temporarily unavailable.' }, { status: 502 });
  }
}
