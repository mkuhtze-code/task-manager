import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { checkRateLimit } from '@/lib/ratelimit';
import { assessDailyMobilityDay } from '@/lib/mobility/dailyAssessment';
import { buildGoogleRouteMatrixPayload, normalizeGoogleRouteMatrix, type MobilityCoordinate } from '@/lib/mobility/routeMatrix';
import type { MobilityLeg, MobilityStop } from '@/lib/mobility/dailyRoute';
import { calendarDateOffset, localDateStrInTimeZone } from '@/lib/travelContext';
import { mergeDailyWorkLocationOverride, resolveWorkLocationForDate, type WorkLocationChoice } from '@/lib/mobility/workLocationPreference';

export const runtime = 'nodejs';

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function dateParts(date: Date, zone: string) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}
function zonedBoundary(day: string, clock: string, zone: string): Date {
  const target = new Date(day + 'T' + clock + ':00.000Z');
  let guess = target.getTime();
  for (let i = 0; i < 3; i++) {
    const p = dateParts(new Date(guess), zone);
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    guess += target.getTime() - represented;
  }
  return new Date(guess);
}
function coords(id: string, label: string, lat: unknown, lng: unknown): MobilityCoordinate | null {
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  return { id, label, lat, lng };
}

type RouteGeometry = { encodedPolyline: string; mapImageDataUrl: string | null; distanceMeters: number | null; durationMins: number | null; calculatedAt: string; source: 'google_routes_traffic_aware' };
async function calculateRouteGeometry(
  points: MobilityCoordinate[],
  departureAt: string,
  apiKey: string,
): Promise<RouteGeometry | null> {
  if (points.length < 2) return null;
  if (points.length === 2 && points[0].lat === points[1].lat && points[0].lng === points[1].lng) return null;
  const [origin, ...tail] = points;
  const destination = tail[tail.length - 1];
  const intermediates = tail.slice(0, -1);
  try {
    const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration' },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        intermediates: intermediates.map((point) => ({ location: { latLng: { latitude: point.lat, longitude: point.lng } } })),
        travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
        departureTime: departureAt, polylineQuality: 'HIGH',
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      console.error('[mobility.day-assessment] route geometry provider failure', response.status);
      return null;
    }
    const payload = await response.json() as { routes?: Array<{ polyline?: { encodedPolyline?: string }; distanceMeters?: number; duration?: string }> };
    const route = payload.routes?.[0];
    const encodedPolyline = route?.polyline?.encodedPolyline;
    if (!encodedPolyline) return null;
    const seconds = typeof route.duration === 'string' ? Number(route.duration.replace(/s$/, '')) : Number.NaN;
    let mapImageDataUrl: string | null = null;
    try {
      const mapUrl = new URL('https://maps.googleapis.com/maps/api/staticmap');
      mapUrl.searchParams.set('size', '640x320');
      mapUrl.searchParams.set('scale', '2');
      mapUrl.searchParams.set('maptype', 'roadmap');
      mapUrl.searchParams.set('path', 'weight:5|color:0x2451d4|enc:' + encodedPolyline);
      let stopNumber = 0;
      intermediates.forEach((point) => {
        const markerLabel = point.id === 'office-start' ? 'O' : String(++stopNumber);
        mapUrl.searchParams.append('markers', 'label:' + markerLabel + '|' + point.lat + ',' + point.lng);
      });
      mapUrl.searchParams.set('key', apiKey);
      const mapResponse = await fetch(mapUrl.toString(), { signal: AbortSignal.timeout(8000) });
      if (mapResponse.ok && (mapResponse.headers.get('content-type') || '').startsWith('image/')) {
        const bytes = Buffer.from(await mapResponse.arrayBuffer());
        mapImageDataUrl = 'data:image/png;base64,' + bytes.toString('base64');
      } else {
        console.warn('[mobility.day-assessment] static map image unavailable; retaining route geometry preview');
      }
    } catch {
      console.warn('[mobility.day-assessment] static map image request unavailable; retaining route geometry preview');
    }
    return { encodedPolyline, mapImageDataUrl, distanceMeters: typeof route.distanceMeters === 'number' ? route.distanceMeters : null,
      durationMins: Number.isFinite(seconds) ? Math.ceil(seconds / 60) : null,
      calculatedAt: new Date().toISOString(), source: 'google_routes_traffic_aware' };
  } catch (error) {
    console.error('[mobility.day-assessment] route geometry request failed', error);
    return null;
  }
}

function mins(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 1440 ? Math.ceil(n) : null;
}

export async function GET(request: NextRequest) {
  // The MCP tool calls this route with a Dokkit OAuth bearer token. Accept that
  // verified machine credential first; browser sessions still use verifyUser.
  const machineAuth = await authenticateClaudeRequest(request, 'today:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:mobility-day-assessment`);
  if (!allowed) return NextResponse.json({ error: 'Too many mobility assessments. Try again shortly.' }, { status: 429 });
  const requestedDate = request.nextUrl.searchParams.get('date');
  const includeMap = request.nextUrl.searchParams.get('includeMap') === '1';
  if (requestedDate && !validDate(requestedDate)) return NextResponse.json({ error: 'date must be YYYY-MM-DD.' }, { status: 400 });

  const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings')
    .select('timezone,work_start,home_location_text,home_lat,home_lng,work_location_text,work_lat,work_lng,work_location_preferences,daily_work_location_overrides,daily_mobility_route_orders')
    .eq('user_id', auth.userId).maybeSingle();
  if (settingsError) return NextResponse.json({ error: 'Could not read private mobility settings.' }, { status: 503 });
  const timeZone = settings?.timezone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch {
    return NextResponse.json({ error: 'Workspace timezone is invalid.' }, { status: 500 });
  }
  const today = localDateStrInTimeZone(new Date(), timeZone);
  const day = requestedDate ?? today;
  const workLocation = resolveWorkLocationForDate({ date: day, weekdayPreferences: settings?.work_location_preferences, dailyOverrides: settings?.daily_work_location_overrides });
  const configuredStartAt = zonedBoundary(day, settings?.work_start || '08:00', timeZone);
  if (!Number.isFinite(configuredStartAt.getTime())) return NextResponse.json({ error: 'Workspace work-start time is invalid.' }, { status: 500 });
  const now = new Date();
  const startAt = day === today && configuredStartAt.getTime() < now.getTime() ? now : configuredStartAt;

  const [taskResult, meetingResult, eventResult, jobResult] = await Promise.all([
    supabaseAdmin.from('tasks')
      .select('id,text,status,estimate_mins,logged_mins,surface_date,intended_time,time_role,job_id,location_text,lat,lng,requires_visit')
      .eq('user_id', auth.userId).neq('status', 'done')
      .eq('surface_date', day),
    supabaseAdmin.from('meetings')
      .select('id,text,status,duration_mins,start_time,source,job_id,location_text,lat,lng')
      .eq('user_id', auth.userId).gte('start_time', zonedBoundary(day, '00:00', timeZone).toISOString())
      .lt('start_time', zonedBoundary(calendarDateOffset(day, 1), '00:00', timeZone).toISOString()),
    supabaseAdmin.from('calendar_events')
      .select('id,title,start_at,end_at,all_day,location,status')
      .eq('user_id', auth.userId).neq('status', 'cancelled')
      .lt('start_at', zonedBoundary(calendarDateOffset(day, 1), '00:00', timeZone).toISOString())
      .gt('end_at', zonedBoundary(day, '00:00', timeZone).toISOString()),
    supabaseAdmin.from('jobs').select('id,name,location_text,lat,lng,scheduled_date')
      .eq('user_id', auth.userId),
  ]);
  const failed = [taskResult, meetingResult, eventResult, jobResult].find((result) => result.error);
  if (failed?.error) {
    console.error('[mobility.day-assessment] commitment read failed', failed.error.message);
    return NextResponse.json({ error: 'Could not read the day commitments.' }, { status: 503 });
  }
  const jobs = new Map((jobResult.data ?? []).map((job) => [job.id, job]));
  const stops: MobilityStop[] = [];
  const unresolved: Array<{ id: string; title: string; reason: string }> = [];
  const requiredOnsiteStopIds: string[] = [];
  const addStop = (stop: MobilityStop, requiredOnsite = false) => {
    if (stops.length >= 6) { unresolved.push({ id: stop.id, title: stop.label, reason: 'Daily route limit reached; commitment remains in Dokkit.' }); return; }
    stops.push(stop);
    if (requiredOnsite) requiredOnsiteStopIds.push(stop.id);
  };

  for (const task of taskResult.data ?? []) {
    if (task.time_role === 'conditional' || (!task.requires_visit && task.lat == null && task.lng == null)) continue;
    if (task.requires_visit) requiredOnsiteStopIds.push('task:' + task.id);
    const job = task.job_id ? jobs.get(task.job_id) : null;
    const location = coords('task:' + task.id, task.text, task.lat ?? job?.lat, task.lng ?? job?.lng);
    if (!location) {
      if (task.requires_visit || task.lat != null || task.job_id) unresolved.push({ id: task.id, title: task.text, reason: 'No confirmed coordinates for this visit.' });
      continue;
    }
    const duration = mins(Number(task.estimate_mins || 0) - Number(task.logged_mins || 0));
    if (duration == null) { unresolved.push({ id: task.id, title: task.text, reason: 'A usable remaining duration is not recorded.' }); continue; }
    const fixed = task.intended_time && task.time_role !== 'deadline' ? task.intended_time : null;
    const proposedFixedAt = fixed ? zonedBoundary(day, fixed, timeZone) : null;
    const fixedStartAt = proposedFixedAt && (day !== today || proposedFixedAt.getTime() >= now.getTime()) ? proposedFixedAt.toISOString() : null;
    addStop({ id: location.id, label: task.text, kind: 'task', lat: location.lat, lng: location.lng,
      durationMins: duration, fixedStartAt }, false);
  }
  for (const meeting of meetingResult.data ?? []) {
    if (meeting.source === 'outlook' || ['cancelled','completed','no_show'].includes(meeting.status ?? 'scheduled') || (day === today && meeting.start_time && Date.parse(meeting.start_time) < now.getTime())) continue;
    const location = coords('meeting:' + meeting.id, meeting.text, meeting.lat, meeting.lng);
    if (!location) { if (meeting.location_text || meeting.job_id) unresolved.push({ id: meeting.id, title: meeting.text, reason: 'Meeting location has no confirmed coordinates.' }); continue; }
    const duration = mins(meeting.duration_mins);
    if (duration == null) { unresolved.push({ id: meeting.id, title: meeting.text, reason: 'Meeting duration is not recorded.' }); continue; }
    addStop({ id: location.id, label: meeting.text, kind: 'meeting', lat: location.lat, lng: location.lng,
      durationMins: duration, fixedStartAt: meeting.start_time, fixedEndAt: new Date(new Date(meeting.start_time!).getTime() + duration * 60000).toISOString() }, true);
  }
  for (const event of eventResult.data ?? []) {
    if (event.all_day || !event.start_at || !event.end_at || !event.location) continue;
    const duration = Math.ceil((Date.parse(event.end_at) - Date.parse(event.start_at)) / 60000);
    if (!Number.isFinite(duration) || duration <= 0) continue;
    unresolved.push({ id: event.id, title: event.title, reason: 'Calendar location is text-only and has not been confirmed as coordinates.' });
  }
  for (const job of jobResult.data ?? []) {
    if (job.scheduled_date !== day) continue;
    requiredOnsiteStopIds.push('job:' + job.id);
    if (stops.some((stop) => stop.id === 'job:' + job.id)) continue;
    if (job.lat == null || job.lng == null) { if (job.location_text) unresolved.push({ id: job.id, title: job.name, reason: 'Scheduled Job has no confirmed coordinates.' }); continue; }
    unresolved.push({ id: job.id, title: job.name, reason: 'The Job has a confirmed location, but no visit duration is recorded. It is kept out of timed route sequencing rather than assigned an assumed duration.' });
    addStop({ id: 'job:' + job.id, label: job.name, kind: 'job', lat: job.lat, lng: job.lng, durationMins: null }, false);
  }

  const homeStartPoint = coords('home-start', 'Home', settings?.home_lat, settings?.home_lng);
  const homeEndPoint = coords('home-return', 'Return Home', settings?.home_lat, settings?.home_lng);
  const officeStartPoint = coords('office-start', 'Office', settings?.work_lat, settings?.work_lng);
  const homeStart = homeStartPoint ? { ...homeStartPoint, kind: 'home' as const, durationMins: 0 } : null;
  const homeEnd = homeEndPoint ? { ...homeEndPoint, kind: 'home' as const, durationMins: 0 } : null;
  const officeStart = officeStartPoint ? { ...officeStartPoint, kind: 'office' as const, durationMins: 0 } : null;
  const missingAnchors = { home: !homeStart || !homeEnd, office: !officeStart || !homeEnd };
  const matrixPoints: MobilityCoordinate[] = [
    ...(homeStart ? [homeStart] : []), ...(homeEnd ? [homeEnd] : []), ...(officeStart ? [officeStart] : []),
    ...stops.map((stop) => ({ id: stop.id, label: stop.label, lat: stop.lat!, lng: stop.lng! })),
  ];
  const uniquePoints = matrixPoints.filter((point, index) => matrixPoints.findIndex((other) => other.id === point.id) === index);
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (stops.length && !apiKey) return NextResponse.json({ error: 'Traffic-aware routing is not configured.' }, { status: 503 });
  let legs: MobilityLeg[] = [];
  let commuteToOffice: MobilityLeg | null = null;
  const generatedAt = new Date().toISOString();
  if (uniquePoints.length >= 2 && apiKey) {
    try {
      const provider = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,staticDuration,distanceMeters,condition,status' },
        body: JSON.stringify(buildGoogleRouteMatrixPayload(uniquePoints, startAt.toISOString())),
        signal: AbortSignal.timeout(12000),
      });
      if (!provider.ok) {
        console.error('[mobility.day-assessment] route provider failure', provider.status);
        return NextResponse.json({ error: 'Traffic-aware route calculation is temporarily unavailable.' }, { status: 502 });
      }
      const normalized = normalizeGoogleRouteMatrix(await provider.json(), uniquePoints, generatedAt, startAt.toISOString());
      const commute = normalized.find((leg) => leg.fromId === 'home-start' && leg.toId === 'office-start' && leg.status === 'ok' && leg.durationMins != null);
      commuteToOffice = commute?.durationMins == null ? null : {
        fromId: commute.fromId, toId: commute.toId, durationMins: commute.durationMins,
        distanceMeters: commute.distanceMeters, source: 'traffic_aware', calculatedAt: commute.calculatedAt,
      };
      legs = normalized.filter((leg) => leg.status === 'ok' && leg.durationMins != null).map((leg) => ({
        fromId: leg.fromId, toId: leg.toId, durationMins: leg.durationMins!, distanceMeters: leg.distanceMeters,
        source: 'traffic_aware', calculatedAt: leg.calculatedAt,
      }));
    } catch (error) {
      console.error('[mobility.day-assessment] route calculation failed', error);
      return NextResponse.json({ error: 'Traffic-aware route calculation is temporarily unavailable.' }, { status: 502 });
    }
  }
  const homeCandidate = homeStart && homeEnd ? { start: homeStart as MobilityStop, returnTo: homeEnd as MobilityStop, legs } : null;
  const officeCandidate = officeStart && homeEnd ? { start: officeStart as MobilityStop, returnTo: homeEnd as MobilityStop, legs,
    commuteToStart: homeStart ? commuteToOffice : null } : null;
  const assessment = assessDailyMobilityDay({
    day, dayStartAt: startAt.toISOString(), nowAt: now.toISOString(), stops,
    requiredOnsiteStopIds: [...new Set(requiredOnsiteStopIds)],
    pinnedOrderIds: (() => { const orders = settings?.daily_mobility_route_orders; const value = orders && typeof orders === 'object' && !Array.isArray(orders) ? (orders as Record<string, unknown>)[day] : null; return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []; })(),
    home: homeCandidate, office: officeCandidate, generatedAt,
  });
  const redactHomeAnchor = (plan: typeof assessment.home) => plan ? ({
    ...plan,
    stops: plan.stops.map((item) => item.stop.id === 'home-return'
      ? { ...item, stop: { ...item.stop, lat: null, lng: null } }
      : item),
  }) : null;
  const publicAssessment = {
    ...assessment,
    home: redactHomeAnchor(assessment.home),
    office: redactHomeAnchor(assessment.office),
  };
  const routeGeometry = includeMap && apiKey ? await Promise.all([
    assessment.home && homeStartPoint && homeEndPoint ? calculateRouteGeometry([
      homeStartPoint,
      ...assessment.home.stops.filter((item) => item.arrivalAt && item.stop.kind !== 'home').map((item) => ({ id: item.stop.id, label: item.stop.label, lat: item.stop.lat!, lng: item.stop.lng! })),
      homeEndPoint,
    ], startAt.toISOString(), apiKey) : Promise.resolve(null),
    assessment.office && homeStartPoint && officeStartPoint && homeEndPoint ? calculateRouteGeometry([
      homeStartPoint, officeStartPoint,
      ...assessment.office.stops.filter((item) => item.arrivalAt && item.stop.kind !== 'home').map((item) => ({ id: item.stop.id, label: item.stop.label, lat: item.stop.lat!, lng: item.stop.lng! })),
      homeEndPoint,
    ], startAt.toISOString(), apiKey) : Promise.resolve(null),
  ]) : [null, null];
  return NextResponse.json({
    schemaVersion: 1, assessment: publicAssessment, missingAnchors, unresolved, commitmentsConsidered: stops.length, workLocation,
    pinnedStopIds: (() => { const orders = settings?.daily_mobility_route_orders; const value = orders && typeof orders === 'object' && !Array.isArray(orders) ? (orders as Record<string, unknown>)[day] : null; return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []; })(),
    routeGeometry: { home: routeGeometry[0], office: routeGeometry[1] },
    provider: stops.length ? 'google_routes_traffic_aware' : 'none',
    routeAssumptions: { departureAt: startAt.toISOString(), configuredWorkStart: configuredStartAt.toISOString(), workStart: settings?.work_start || '08:00', timeZone,
      privateAnchorsUsed: true, rawAnchorAddressesReturned: false },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:mobility-work-location`);
  if (!allowed) return NextResponse.json({ error: 'Too many work-location changes. Try again shortly.' }, { status: 429 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.date !== 'string' || !validDate(body.date) ||
      !(body.workLocation === null || body.workLocation === 'home' || body.workLocation === 'office' || body.workLocation === 'flexible')) {
    return NextResponse.json({ error: 'A valid date and workLocation (home, office, flexible, or null to use the weekday default) are required.' }, { status: 400 });
  }
  const { data: settings, error: readError } = await supabaseAdmin.from('user_settings')
    .select('timezone,work_location_preferences,daily_work_location_overrides')
    .eq('user_id', auth.userId).maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not read work-location settings.' }, { status: 503 });
  const timeZone = settings?.timezone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch {
    return NextResponse.json({ error: 'Workspace timezone is invalid.' }, { status: 500 });
  }
  const today = localDateStrInTimeZone(new Date(), timeZone);
  const overrides = mergeDailyWorkLocationOverride(
    settings?.daily_work_location_overrides,
    body.date,
    body.workLocation as WorkLocationChoice | null,
    today,
  );
  const { error: saveError } = await supabaseAdmin.from('user_settings').upsert({
    user_id: auth.userId,
    daily_work_location_overrides: overrides,
  }, { onConflict: 'user_id' });
  if (saveError) return NextResponse.json({ error: 'Could not save the daily work-location intention.' }, { status: 503 });
  return NextResponse.json({
    ok: true,
    workLocation: resolveWorkLocationForDate({
      date: body.date,
      weekdayPreferences: (settings as Record<string, unknown> | null)?.work_location_preferences,
      dailyOverrides: overrides,
    }),
    persisted: true,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
