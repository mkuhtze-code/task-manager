import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';

type Coords = { lat: number; lng: number };
type RouteLeg = { mins: number; polyline: string | null };

function validCoords(value: { lat?: unknown; lng?: unknown }): value is Coords {
  return typeof value.lat === 'number' && Number.isFinite(value.lat) && value.lat >= -90 && value.lat <= 90 &&
    typeof value.lng === 'number' && Number.isFinite(value.lng) && value.lng >= -180 && value.lng <= 180;
}

/** Provider failures throw so callers never replace saved evidence with a failed refresh. */
async function computeRouteLeg(origin: Coords, destination: Coords): Promise<RouteLeg | null> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error('Google Routes is not configured.');

  const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    signal: AbortSignal.timeout(12_000),
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'routes.duration,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
      destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
      travelMode: 'DRIVE',
    }),
  });
  if (!res.ok) throw new Error(`Google Routes returned HTTP ${res.status}.`);

  let data: { routes?: Array<{ duration?: string; polyline?: { encodedPolyline?: string } }> };
  try {
    data = await res.json();
  } catch {
    throw new Error('Google Routes returned an unreadable response.');
  }
  const route = data.routes?.[0];
  if (!route?.duration) return null;
  const seconds = Number.parseInt(String(route.duration).replace(/s$/, ''), 10);
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Google Routes returned an invalid duration.');
  return { mins: Math.round(seconds / 60), polyline: route.polyline?.encodedPolyline || null };
}

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { allowed } = await checkRateLimit(`user:${auth.userId}:travel-calculate-day`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });

  let body: { trip_day_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'A valid JSON request is required.' }, { status: 400 });
  }
  if (!body || typeof body.trip_day_id !== 'string' || !body.trip_day_id.trim()) {
    return NextResponse.json({ error: 'trip_day_id is required' }, { status: 400 });
  }

  const { data: tripDay, error: dayError } = await supabaseAdmin
    .from('trip_days')
    .select('id, base_lat, base_lng, base_location_text, trip_id, trips!inner(user_id)')
    .eq('id', body.trip_day_id)
    .maybeSingle();

  if (dayError) return NextResponse.json({ error: 'Could not load the Trip day.' }, { status: 503 });
  if (!tripDay) return NextResponse.json({ error: 'Trip day not found' }, { status: 404 });
  if ((tripDay as any).trips?.user_id !== auth.userId) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: activities, error: actError } = await supabaseAdmin
    .from('activities')
    .select('*')
    .eq('trip_day_id', body.trip_day_id)
    .neq('status', 'done')
    .order('order_index', { ascending: true });

  if (actError) return NextResponse.json({ error: 'Could not load the Trip stops.' }, { status: 503 });

  const stops = activities || [];
  const hasBase = validCoords({ lat: tripDay.base_lat, lng: tripDay.base_lng });
  const skipped: string[] = [];
  const unknownLegs: Array<{ from: string; to: string; reason: string }> = [];
  const updates: Array<{ id: string; drive_mins_to_next: number; route_polyline: string | null }> = [];
  let driveFromBaseMins: number | null = null;
  let baseRoutePolyline: string | null = null;

  if (stops.length > 0 && !process.env.GOOGLE_MAPS_API_KEY) {
    return NextResponse.json({ error: 'Google Routes is not configured. Existing route estimates were preserved.' }, { status: 503 });
  }

  // Compute every provider-backed leg before changing any saved route evidence.
  // A timeout, HTTP error or malformed provider response therefore leaves the
  // existing itinerary estimates and polylines untouched.
  try {
    const baseLegPromise = hasBase && stops.length > 0 && validCoords(stops[0])
      ? computeRouteLeg({ lat: tripDay.base_lat as number, lng: tripDay.base_lng as number }, { lat: stops[0].lat, lng: stops[0].lng })
      : Promise.resolve(null);

    const betweenLegPromises = stops.slice(0, -1).map((stop: any, index: number) => {
      const next = stops[index + 1];
      return validCoords(stop) && validCoords(next)
        ? computeRouteLeg({ lat: stop.lat, lng: stop.lng }, { lat: next.lat, lng: next.lng })
        : Promise.resolve(null);
    });

    const returnLegPromise = hasBase && stops.length > 0 && validCoords(stops[stops.length - 1])
      ? computeRouteLeg({ lat: stops[stops.length - 1].lat, lng: stops[stops.length - 1].lng }, { lat: tripDay.base_lat as number, lng: tripDay.base_lng as number })
      : Promise.resolve(null);

    const [baseLeg, betweenLegs, returnLeg] = await Promise.all([
      baseLegPromise, Promise.all(betweenLegPromises), returnLegPromise,
    ]);

    if (hasBase && stops.length > 0) {
      if (baseLeg) {
        driveFromBaseMins = baseLeg.mins;
        baseRoutePolyline = baseLeg.polyline;
      } else {
        skipped.push(stops[0].text);
        unknownLegs.push({
          from: tripDay.base_location_text || 'base', to: stops[0].text,
          reason: validCoords(stops[0]) ? 'route-unavailable' : 'destination-unmapped',
        });
      }
    } else if (!hasBase && stops.length > 0 && tripDay.base_location_text) {
      skipped.push(stops[0].text);
      unknownLegs.push({ from: tripDay.base_location_text, to: stops[0].text, reason: 'base-unmapped' });
    }

    for (let i = 0; i < betweenLegs.length; i += 1) {
      const leg = betweenLegs[i];
      const from = stops[i];
      const to = stops[i + 1];
      if (leg) {
        updates.push({ id: from.id, drive_mins_to_next: leg.mins, route_polyline: leg.polyline });
      } else {
        skipped.push(to.text);
        unknownLegs.push({
          from: from.text, to: to.text,
          reason: validCoords(from) && validCoords(to) ? 'route-unavailable' : 'stop-unmapped',
        });
        updates.push({ id: from.id, drive_mins_to_next: 0, route_polyline: null });
      }
    }

    if (stops.length > 0) {
      const last = stops[stops.length - 1];
      if (hasBase) {
        if (returnLeg) updates.push({ id: last.id, drive_mins_to_next: returnLeg.mins, route_polyline: returnLeg.polyline });
        else {
          skipped.push(last.text);
          unknownLegs.push({
            from: last.text, to: tripDay.base_location_text || 'base',
            reason: validCoords(last) ? 'route-unavailable' : 'stop-unmapped',
          });
        }
      } else {
        // No return base is defined; do not retain an obsolete final leg.
        updates.push({ id: last.id, drive_mins_to_next: 0, route_polyline: null });
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Route provider request failed.';
    return NextResponse.json({
      error: 'Route refresh failed. Existing saved route estimates were preserved.',
      detail,
      preservedExistingRoutes: true,
    }, { status: 502 });
  }

  // Persist the complete newly calculated state only after all provider calls
  // have settled. Unknown legs are explicitly cleared so stale evidence cannot
  // survive a successful refresh.
  const stopWrites = await Promise.all(updates.map((update) =>
    supabaseAdmin.from('activities')
      .update({ drive_mins_to_next: update.drive_mins_to_next, route_polyline: update.route_polyline })
      .eq('id', update.id),
  ));
  if (stopWrites.some((result) => result.error)) {
    return NextResponse.json({
      error: 'Route calculations completed, but one or more stop updates failed. Refresh the Trip day before relying on the saved route.',
      preservedExistingRoutes: false,
    }, { status: 503 });
  }

  if (stops.length > 0 || hasBase) {
    const { error: baseWriteError } = await supabaseAdmin.from('trip_days')
      .update({ drive_from_base_mins: driveFromBaseMins ?? 0, route_polyline: baseRoutePolyline })
      .eq('id', body.trip_day_id);
    if (baseWriteError) {
      return NextResponse.json({
        error: 'Stop routes were updated, but the base route could not be saved. Refresh the Trip day before relying on the complete route.',
        preservedExistingRoutes: false,
      }, { status: 503 });
    }
  }

  return NextResponse.json({
    ok: true, driveFromBaseMins, legsComputed: updates.filter((item) => item.drive_mins_to_next > 0).length,
    skipped, unknownLegs, providerEvidenceUpdated: true,
  });
}
