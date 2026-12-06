import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { zonedDateTime } from '@/lib/travelContext';
import { OperationalServiceError } from '@/lib/operations/operationalService';
import { assessTravelDisruptionImpact, type DisruptionActivity, type TravelDisruptionKind } from '@/lib/travel/travelDisruptionImpact';
import { TRAVEL_DISRUPTION_STATUSES, validateTravelDisruptionStatusTransition, type TravelDisruptionStatus } from '@/lib/travel/travelDisruptionLifecycle';

type DbClient = typeof supabaseAdmin;
type SourceKind = 'manual' | 'document' | 'email';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS: TravelDisruptionKind[] = ['delay','cancellation','schedule_change','missed_connection','booking_change','closure','weather','other'];
const reject = (message: string): never => { throw new OperationalServiceError(message); };

function textValue(value: unknown, name: string, max: number, required = false): string | null {
  if (value === undefined || value === null) {
    if (required) reject(name + ' is required.');
    return null;
  }
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) reject(name + ' is invalid.');
  return value as string;
}
function timestamp(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) reject(name + ' must be an ISO timestamp.');
  return value as string;
}

async function loadTripContext(db: DbClient, userId: string, tripId: string) {
  const { data: trip, error: tripError } = await db.from('trips').select('id,time_zone').eq('id', tripId).eq('user_id', userId).maybeSingle();
  if (tripError) throw tripError;
  if (!trip) return reject('Trip does not belong to this workspace.');
  const timeZone = trip.time_zone || 'UTC';
  const { data: days, error: daysError } = await db.from('trip_days').select('id,date').eq('trip_id', tripId).order('date');
  if (daysError) throw daysError;
  const dayIds = (days ?? []).map((day) => day.id);
  if (!dayIds.length) return { timeZone, days: [], activities: [] as DisruptionActivity[] };
  const { data: activities, error: activitiesError } = await db.from('activities')
    .select('id,trip_day_id,text,order_index,status,time_type,fixed_time,lat,lng')
    .eq('user_id', userId).in('trip_day_id', dayIds).order('order_index');
  if (activitiesError) throw activitiesError;
  const dateByDay = new Map((days ?? []).map((day) => [day.id, day.date]));
  return {
    timeZone,
    days: days ?? [],
    activities: (activities ?? []).map((item) => ({
      id: item.id, tripDayId: item.trip_day_id, date: dateByDay.get(item.trip_day_id) ?? '',
      text: item.text, orderIndex: item.order_index, status: item.status,
      timeType: item.time_type, fixedTime: item.fixed_time, lat: item.lat, lng: item.lng,
    })) as DisruptionActivity[],
  };
}

export async function listTravelDisruptions(
  userId: string, input: { tripId: string; limit?: number }, db: DbClient = supabaseAdmin,
) {
  if (!UUID.test(input.tripId)) reject('tripId must be a valid UUID.');
  const limit = input.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) reject('limit must be between 1 and 200.');
  const { data: trip, error: tripError } = await db.from('trips').select('id').eq('id', input.tripId).eq('user_id', userId).maybeSingle();
  if (tripError) throw tripError;
  if (!trip) reject('Trip does not belong to this workspace.');
  const { data, error } = await db.from('travel_disruptions').select('*')
    .eq('user_id', userId).eq('trip_id', input.tripId)
    .order('observed_at', { ascending: false }).limit(limit);
  if (error) throw error;
  const context = await loadTripContext(db, userId, input.tripId);
  const disruptions = (data ?? []).map((item) => {
    if (item.status === 'resolved' || item.status === 'dismissed') return item;
    const linkedActivity = item.activity_id
      ? context.activities.find((activity) => activity.id === item.activity_id) ?? null
      : null;
    const impact = assessTravelDisruptionImpact({
      kind: item.kind as TravelDisruptionKind, timeZone: context.timeZone, linkedActivity,
      itinerary: context.activities, originalEndAt: item.original_end_at, revisedEndAt: item.revised_end_at,
    });
    return { ...item, impact_snapshot: impact, impact_assessed_at: new Date().toISOString() };
  });
  return { tripId: input.tripId, disruptions, returnedCount: disruptions.length, limit, readOnly: true };
}

export async function createTravelDisruption(userId: string, input: {
  requestId: string; tripId: string; kind: TravelDisruptionKind; title: string;
  details?: string | null; travelDocumentId?: string | null; activityId?: string | null;
  sourceKind?: SourceKind; providerReference?: string | null; observedAt?: string | null;
  effectiveAt?: string | null; originalStartAt?: string | null; originalEndAt?: string | null;
  revisedStartAt?: string | null; revisedEndAt?: string | null;
}, db: DbClient = supabaseAdmin) {
  if (!UUID.test(input.requestId) || !UUID.test(input.tripId)) reject('requestId and tripId must be valid UUIDs.');
  if (!KINDS.includes(input.kind)) reject('kind is unsupported.');
  const title = textValue(input.title, 'title', 200, true) as string;
  const details = textValue(input.details, 'details', 4000);
  const providerReference = textValue(input.providerReference, 'providerReference', 160);
  const sourceKind = input.sourceKind ?? 'manual';
  if (!['manual','document','email'].includes(sourceKind)) reject('sourceKind is unsupported.');
  const travelDocumentId = input.travelDocumentId ?? null;
  const requestedActivityId = input.activityId ?? null;
  if (travelDocumentId && !UUID.test(travelDocumentId)) reject('travelDocumentId must be a UUID.');
  if (requestedActivityId && !UUID.test(requestedActivityId)) reject('activityId must be a UUID.');
  const observedAt = timestamp(input.observedAt, 'observedAt') ?? new Date().toISOString();
  const effectiveAt = timestamp(input.effectiveAt, 'effectiveAt');
  const originalStartAt = timestamp(input.originalStartAt, 'originalStartAt');
  const originalEndAt = timestamp(input.originalEndAt, 'originalEndAt');
  const revisedStartAt = timestamp(input.revisedStartAt, 'revisedStartAt');
  const revisedEndAt = timestamp(input.revisedEndAt, 'revisedEndAt');
  if (originalStartAt && originalEndAt && Date.parse(originalEndAt) < Date.parse(originalStartAt)) reject('originalEndAt cannot precede originalStartAt.');
  if (revisedStartAt && revisedEndAt && Date.parse(revisedEndAt) < Date.parse(revisedStartAt)) reject('revisedEndAt cannot precede revisedStartAt.');

  const context = await loadTripContext(db, userId, input.tripId);
  let linkedActivityId = requestedActivityId;
  let tripDayId: string | null = null;
  let evidenceStatus: 'unverified' | 'documented' = 'unverified';
  if (travelDocumentId) {
    const { data: doc, error } = await db.from('travel_documents')
      .select('id,trip_id,user_id,activity_id,trip_day_id,storage_path')
      .eq('id', travelDocumentId).eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (!doc || doc.trip_id !== input.tripId) return reject('travelDocumentId must belong to the selected Trip.');
    if (linkedActivityId && doc.activity_id && linkedActivityId !== doc.activity_id) reject('activityId conflicts with the linked Travel record activity.');
    linkedActivityId = linkedActivityId ?? doc.activity_id;
    tripDayId = doc.trip_day_id;
    if (doc.storage_path && sourceKind !== 'manual') evidenceStatus = 'documented';
  }
  const linkedActivity = linkedActivityId
    ? context.activities.find((item) => item.id === linkedActivityId) ?? null
    : null;
  if (linkedActivityId && !linkedActivity) reject('activityId must belong to this Trip.');
  if (linkedActivity && tripDayId && linkedActivity.tripDayId !== tripDayId) {
    reject('A disruption linked to a Trip-day record must reference an activity on that same day.');
  }
  tripDayId = linkedActivity?.tripDayId ?? tripDayId;
  const impact = assessTravelDisruptionImpact({
    kind: input.kind, timeZone: context.timeZone, linkedActivity,
    itinerary: context.activities, originalEndAt, revisedEndAt,
  });
  const payload = {
    user_id: userId, trip_id: input.tripId, travel_document_id: travelDocumentId,
    activity_id: linkedActivityId, trip_day_id: tripDayId, request_id: input.requestId,
    kind: input.kind, status: 'open', source_kind: sourceKind, evidence_status: evidenceStatus,
    title: title.trim(), details, provider_reference: providerReference, observed_at: observedAt,
    effective_at: effectiveAt, original_start_at: originalStartAt, original_end_at: originalEndAt,
    revised_start_at: revisedStartAt, revised_end_at: revisedEndAt, impact_snapshot: impact,
  };
  const { data: existing, error: existingError } = await db.from('travel_disruptions')
    .select('*').eq('user_id', userId).eq('request_id', input.requestId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    const same = existing.trip_id === input.tripId && existing.travel_document_id === travelDocumentId
      && existing.activity_id === linkedActivityId && existing.kind === input.kind
      && existing.title === payload.title && existing.details === details && existing.source_kind === sourceKind
      && existing.provider_reference === providerReference && existing.original_start_at === originalStartAt
      && existing.original_end_at === originalEndAt && existing.revised_start_at === revisedStartAt
      && existing.revised_end_at === revisedEndAt && existing.effective_at === effectiveAt;
    if (!same) reject('This requestId was already used for different disruption details.');
    return { disruption: existing, impact: existing.impact_snapshot, alreadyExisted: true, itineraryChanged: false };
  }
  const { data, error } = await db.from('travel_disruptions').insert(payload).select('*').single();
  if (error) {
    if (error.code === '23505') reject('This requestId was concurrently used. Read the Trip disruptions before retrying.');
    throw error;
  }
  return { disruption: data, impact, alreadyExisted: false, itineraryChanged: false };
}


export async function updateTravelDisruptionStatus(userId: string, input: {
  disruptionId: string; expectedUpdatedAt: string; status: TravelDisruptionStatus; tripId?: string;
}, db: DbClient = supabaseAdmin) {
  if (!UUID.test(input.disruptionId) || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) reject('disruptionId and expectedUpdatedAt are required.');
  if (!TRAVEL_DISRUPTION_STATUSES.includes(input.status)) reject('status is unsupported.');
  const { data: current, error: readError } = await db.from('travel_disruptions')
    .select('*').eq('id', input.disruptionId).eq('user_id', userId).maybeSingle();
  if (readError) throw readError;
  if (!current) reject('Travel disruption was not found in this workspace.');
  if (input.tripId && current.trip_id !== input.tripId) reject('Travel disruption does not belong to the selected Trip.');
  if (current.updated_at !== input.expectedUpdatedAt) reject('Travel disruption changed since it was read. Refresh it before retrying.');
  const transition = validateTravelDisruptionStatusTransition(current.status as TravelDisruptionStatus, input.status);
  if (!transition.ok) reject(transition.reason);
  if (current.status === input.status) return { disruption: current, alreadyApplied: true, verified: true };
  const now = new Date().toISOString();
  const { data, error } = await db.from('travel_disruptions').update({
    status: input.status, resolved_at: input.status === 'resolved' ? now : null, updated_at: now,
  }).eq('id', input.disruptionId).eq('user_id', userId).eq('updated_at', input.expectedUpdatedAt)
    .select('*').maybeSingle();
  if (error) throw error;
  if (!data) reject('Travel disruption changed while it was being saved. Refresh it before retrying.');
  return { disruption: data, alreadyApplied: false, verified: true };
}


/**
 * Compare user-supplied recovery candidates against the next fixed activity
 * in an owned Trip. Candidate timing is assessed against persisted itinerary
 * context; callers cannot replace the downstream commitment used for comparison.
 */
export async function assessTravelDisruptionRecovery(
  userId: string,
  input: {
    tripId: string;
    disruptionId: string;
    options: Array<{
      id: string;
      label: string;
      proposedArrivalAt: string | null;
      transferEstimateMins?: number | null;
      bookingUrl?: string | null;
      sourceLabel?: string | null;
    }>;
  },
  db: DbClient = supabaseAdmin,
) {
  if (!UUID.test(input.tripId) || !UUID.test(input.disruptionId)) reject('tripId and disruptionId must be valid UUIDs.');
  if (!Array.isArray(input.options) || input.options.length < 1 || input.options.length > 20) {
    reject('Supply between 1 and 20 recovery options.');
  }
  const { data: disruption, error: disruptionError } = await db.from('travel_disruptions')
    .select('id,trip_id,user_id,activity_id,kind,status,title,evidence_status,updated_at')
    .eq('id', input.disruptionId).eq('trip_id', input.tripId).eq('user_id', userId).maybeSingle();
  if (disruptionError) throw disruptionError;
  if (!disruption) throw new OperationalServiceError('Disruption does not belong to this Trip.');
  if (!['open', 'acknowledged'].includes(disruption.status)) reject('Recovery comparison is available only for active disruptions.');

  const context = await loadTripContext(db, userId, input.tripId);
  const linked = disruption.activity_id
    ? context.activities.find((activity) => activity.id === disruption.activity_id) ?? null
    : null;
  const next = linked ? context.activities
    .filter((activity) =>
      (activity.date > linked.date || (activity.date === linked.date && activity.orderIndex > linked.orderIndex)) &&
      activity.status !== 'done' && activity.timeType === 'fixed' && !!activity.fixedTime,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.orderIndex - b.orderIndex)[0] ?? null : null;
  const nextFixedAt = next ? zonedDateTime(next.date, (next.fixedTime as string).slice(0, 5), context.timeZone)?.toISOString() ?? null : null;
  const { assessTravelRecoveryOptions } = await import('@/lib/travel/travelRecoveryPlanning');
  const origin = linked && typeof linked.lat === 'number' && typeof linked.lng === 'number'
    ? { lat: linked.lat, lng: linked.lng } : null;
  const destination = next && typeof next.lat === 'number' && typeof next.lng === 'number'
    ? { lat: next.lat, lng: next.lng } : null;
  const validCoords = (point: { lat: number; lng: number } | null) => !!point &&
    Number.isFinite(point.lat) && point.lat >= -90 && point.lat <= 90 &&
    Number.isFinite(point.lng) && point.lng >= -180 && point.lng <= 180;
  const routeEstimate = async (departureAt: string | null): Promise<number | null> => {
    if (!validCoords(origin) || !validCoords(destination) || !departureAt || !process.env.GOOGLE_MAPS_API_KEY) return null;
    const from = origin;
    const to = destination;
    if (!from || !to) return null;
    try {
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': process.env.GOOGLE_MAPS_API_KEY,
          'X-Goog-FieldMask': 'routes.duration' },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
          departureTime: new Date(departureAt).toISOString(),
        }),
      });
      if (!response.ok) return null;
      const payload = await response.json() as { routes?: Array<{ duration?: string }> };
      const seconds = Number.parseInt((payload.routes?.[0]?.duration ?? '').replace(/s$/, ''), 10);
      return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds / 60) : null;
    } catch { return null; }
  };
  const enrichedOptions = await Promise.all(input.options.map(async (option) => ({
    ...option,
    calculatedTransferEstimateMins: option.transferEstimateMins == null
      ? await routeEstimate(option.proposedArrivalAt) : null,
    nextFixedAt,
    nextFixedTitle: next?.text ?? null,
  })));
  const assessment = assessTravelRecoveryOptions(enrichedOptions);
  return {
    tripId: input.tripId,
    disruption: {
      id: disruption.id,
      title: disruption.title,
      kind: disruption.kind,
      status: disruption.status,
      evidenceStatus: disruption.evidence_status,
      linkedActivityId: linked?.id ?? null,
      linkedActivityTitle: linked?.text ?? null,
    },
    downstreamCommitment: next ? {
      activityId: next.id,
      title: next.text,
      tripDate: next.date,
      tripLocalTime: next.fixedTime,
      absoluteTime: nextFixedAt,
      timeZone: context.timeZone,
    } : null,
    ...assessment,
    readOnly: true as const,
    persistedRecordsChanged: false as const,
  };
}
