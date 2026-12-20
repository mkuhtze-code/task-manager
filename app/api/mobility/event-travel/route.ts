import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import {
  buildGoogleRouteMatrixPayload,
  normalizeGoogleRouteMatrix,
  type MobilityCoordinate,
} from '@/lib/mobility/routeMatrix';
import {
  deriveEventTravel,
  eventTravelPointId,
  type EventTravelBase,
  type EventTravelInputEvent,
  type EventTravelRouteLegs,
} from '@/lib/mobility/eventTravel';
import { geocodeAddress } from '@/lib/mobility/geocodeAddress';
import { resolveWorkLocationForDate } from '@/lib/mobility/workLocationPreference';
import { calendarDateOffset, localDateStrInTimeZone, zonedDateTime } from '@/lib/travelContext';

export const runtime = 'nodejs';

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validCoords(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:mobility-event-travel`);
  if (!allowed) return NextResponse.json({ error: 'Too many event travel checks. Try again shortly.' }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const requestedDate = params.get('date');
  const meetingId = params.get('meetingId');
  if (meetingId) {
    if (!/^[0-9a-f-]{8,64}$/i.test(meetingId)) return NextResponse.json({ error: 'meetingId is invalid.' }, { status: 400 });
  } else if (requestedDate && !validDate(requestedDate)) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD.' }, { status: 400 });
  }

  const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings')
    .select('timezone,home_location_text,home_lat,home_lng,work_location_text,work_lat,work_lng,work_location_preferences,daily_work_location_overrides')
    .eq('user_id', auth.userId).maybeSingle();
  if (settingsError) return NextResponse.json({ error: 'Could not read private travel settings.' }, { status: 503 });
  const timeZone = settings?.timezone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch {
    return NextResponse.json({ error: 'Workspace timezone is invalid.' }, { status: 500 });
  }

  let day: string;
  if (meetingId) {
    const { data: meetingRow, error: meetingError } = await supabaseAdmin.from('meetings')
      .select('id,start_time,planned_date,source,status')
      .eq('user_id', auth.userId).eq('id', meetingId).maybeSingle();
    if (meetingError) return NextResponse.json({ error: 'Could not read the event.' }, { status: 503 });
    if (!meetingRow) return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    if (meetingRow.start_time && Number.isFinite(Date.parse(meetingRow.start_time))) {
      day = localDateStrInTimeZone(new Date(meetingRow.start_time), timeZone);
    } else if (validDate(meetingRow.planned_date)) {
      day = meetingRow.planned_date;
    } else {
      return NextResponse.json({ schemaVersion: 1, date: null, timeZone, origin: null, returnTo: null, events: [], provider: 'none', noTime: true }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
  } else {
    day = requestedDate && validDate(requestedDate) ? requestedDate : localDateStrInTimeZone(new Date(), timeZone);
  }

  const dayStart = zonedDateTime(day, '00:00', timeZone);
  const nextDayStart = zonedDateTime(calendarDateOffset(day, 1), '00:00', timeZone);
  if (!dayStart || !nextDayStart) return NextResponse.json({ error: 'The day boundary could not be resolved.' }, { status: 500 });

  const [meetingsResult, eventsResult] = await Promise.all([
    supabaseAdmin.from('meetings')
      .select('id,text,kind,status,duration_mins,start_time,source,location_text,lat,lng,trip_id')
      .eq('user_id', auth.userId)
      .gte('start_time', dayStart.toISOString())
      .lt('start_time', nextDayStart.toISOString()),
    supabaseAdmin.from('calendar_events')
      .select('id,title,start_at,end_at,all_day,location,status,trip_id')
      .eq('user_id', auth.userId)
      .neq('status', 'cancelled')
      .lt('start_at', nextDayStart.toISOString())
      .gt('end_at', dayStart.toISOString()),
  ]);
  const failed = [meetingsResult, eventsResult].find((result) => result.error);
  if (failed?.error) {
    console.error('[mobility.event-travel] event read failed', failed.error.message);
    return NextResponse.json({ error: 'Could not read the day events.' }, { status: 503 });
  }

  const candidates: EventTravelInputEvent[] = [];
  for (const meeting of meetingsResult.data ?? []) {
    if (meeting.source === 'outlook') continue;
    if (meeting.status && !['scheduled', 'tentative'].includes(meeting.status)) continue;
    const startMs = meeting.start_time ? Date.parse(meeting.start_time) : Number.NaN;
    const durationMins = typeof meeting.duration_mins === 'number' ? meeting.duration_mins : 0;
    if (!Number.isFinite(startMs) || durationMins <= 0) continue;
    const startAt = new Date(startMs).toISOString();
    const endAt = new Date(startMs + durationMins * 60000).toISOString();
    candidates.push({
      source: 'meeting', recordId: meeting.id,
      title: meeting.text?.trim() || 'Event',
      startAt, endAt,
      address: meeting.location_text ?? null,
      lat: meeting.lat ?? null, lng: meeting.lng ?? null,
      linkedToTrip: Boolean(meeting.trip_id),
    });
  }
  for (const event of eventsResult.data ?? []) {
    if (event.all_day) continue;
    if (event.status === 'cancelled') continue;
    const startMs = Date.parse(event.start_at);
    const endMs = Date.parse(event.end_at);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    candidates.push({
      source: 'calendar', recordId: event.id,
      title: event.title?.trim() || 'Calendar event',
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      address: event.location ?? null,
      lat: null, lng: null,
      linkedToTrip: Boolean(event.trip_id),
    });
  }

  const home = validCoords(settings?.home_lat, settings?.home_lng);
  const work = validCoords(settings?.work_lat, settings?.work_lng);
  const workLocation = resolveWorkLocationForDate({
    date: day,
    weekdayPreferences: settings?.work_location_preferences,
    dailyOverrides: settings?.daily_work_location_overrides,
  });
  const originChoice = workLocation.intended === 'home'
    ? (home ? { label: 'Home', ...home } : work ? { label: 'Office', ...work } : null)
    : (work ? { label: 'Office', ...work } : home ? { label: 'Home', ...home } : null);
  const returnChoice = home
    ? { label: 'Home', ...home }
    : work ? { label: 'Office', ...work } : null;
  const origin: EventTravelBase = originChoice;
  const returnTo: EventTravelBase = returnChoice;

  const apiKey = process.env.GOOGLE_MAPS_API_KEY || '';
  const geocodeCache = new Map<string, { lat: number; lng: number } | null>();
  const resolved: EventTravelInputEvent[] = [];
  for (const event of candidates) {
    let { lat, lng } = event;
    if (!validCoords(lat, lng) && event.address?.trim() && apiKey) {
      const key = event.address.trim().toLocaleLowerCase();
      if (!geocodeCache.has(key)) geocodeCache.set(key, await geocodeAddress(event.address, apiKey));
      const hit = geocodeCache.get(key) ?? null;
      if (hit) { lat = hit.lat; lng = hit.lng; }
    }
    resolved.push({ ...event, lat, lng });
  }

  // Build one route matrix from the start base, the return base and each
  // event that has a confirmed or geocoded point. Same provider and helpers
  // as the Daily mobility assessment.
  const points: MobilityCoordinate[] = [];
  const addPoint = (point: MobilityCoordinate) => {
    if (!points.some((existing) => existing.id === point.id)) points.push(point);
  };
  const originPointId = 'event-travel-origin';
  const returnPointId = 'event-travel-return';
  if (origin) addPoint({ id: originPointId, label: origin.label, lat: origin.lat, lng: origin.lng });
  if (returnTo) addPoint({ id: returnPointId, label: returnTo.label, lat: returnTo.lat, lng: returnTo.lng });
  for (const event of resolved) {
    const point = validCoords(event.lat, event.lng);
    if (!point) continue;
    addPoint({
      id: eventTravelPointId(event.source, event.recordId),
      label: event.title, lat: point.lat, lng: point.lng,
    });
  }

  const legDurations = new Map<string, number>();
  let provider: 'google_routes_traffic_aware' | 'none' = 'none';
  if (apiKey && points.length >= 2 && (origin || returnTo) && points.some((point) => point.id.startsWith('event:'))) {
    try {
      const departureAt = new Date(Math.max(Date.now(), dayStart.getTime())).toISOString();
      const providerResponse = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,staticDuration,distanceMeters,condition,status' },
        body: JSON.stringify(buildGoogleRouteMatrixPayload(points, departureAt)),
        signal: AbortSignal.timeout(12000),
      });
      if (providerResponse.ok) {
        const normalized = normalizeGoogleRouteMatrix(
          await providerResponse.json(), points, new Date().toISOString(), departureAt,
        );
        for (const leg of normalized) {
          if (leg.status === 'ok' && leg.durationMins != null) {
            legDurations.set(`${leg.fromId}->${leg.toId}`, leg.durationMins);
          }
        }
        provider = 'google_routes_traffic_aware';
      } else {
        console.error('[mobility.event-travel] route provider failure', providerResponse.status);
      }
    } catch (error) {
      console.error('[mobility.event-travel] route calculation failed', error);
    }
  }

  const routes: Record<string, EventTravelRouteLegs> = {};
  for (const event of resolved) {
    const key = `${event.source}:${event.recordId}`;
    const eventPointId = eventTravelPointId(event.source, event.recordId);
    routes[key] = {
      outboundMins: origin ? legDurations.get(`${originPointId}->${eventPointId}`) ?? null : null,
      returnMins: returnTo ? legDurations.get(`${eventPointId}->${returnPointId}`) ?? null : null,
    };
  }

  const events = deriveEventTravel({ events: resolved, origin, returnTo, routes });

  return NextResponse.json({
    schemaVersion: 1,
    date: day,
    timeZone,
    origin: origin ? { label: origin.label } : null,
    returnTo: returnTo ? { label: returnTo.label } : null,
    startPointMissing: origin === null,
    events,
    provider,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
