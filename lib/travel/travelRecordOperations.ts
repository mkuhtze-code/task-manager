import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { OperationalServiceError } from '@/lib/operations/operationalService';
import type { TravelDocType, TravelRecordKind } from '@/lib/travel/travelDocuments';
import { TRAVEL_BOOKING_STATUSES, validateTravelBookingTransition, type TravelBookingStatus } from '@/lib/travel/travelBookingLifecycle';

type DbClient = typeof supabaseAdmin;
const KINDS: TravelRecordKind[] = ['flight','accommodation','ground_transport','reservation','activity','insurance','correspondence','note','other'];
const DOC_TYPES: TravelDocType[] = ['flight','booking','ticket','email','note','other'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const reject = (message: string): never => { throw new OperationalServiceError(message); };

function validateText(value: unknown, label: string, max: number, required = false): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null && !required) return null;
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) reject(label + ' is invalid.');
  return value as string;
}
function validateTimestamp(value: unknown, label: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return reject(label + ' must be a valid ISO timestamp or null.');
  return value;
}
async function ownedTrip(db: DbClient, userId: string, tripId: string) {
  const { data, error } = await db.from('trips').select('id').eq('id', tripId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) reject('Trip does not belong to this workspace.');
}
async function validateLinks(db: DbClient, userId: string, tripId: string, tripDayId?: string | null, activityId?: string | null) {
  if (tripDayId) {
    const { data, error } = await db.from('trip_days').select('id,trip_id').eq('id', tripDayId).eq('trip_id', tripId).maybeSingle();
    if (error) throw error;
    if (!data) reject('tripDayId must belong to the selected Trip.');
  }
  if (activityId) {
    const { data, error } = await db.from('activities').select('id,trip_day_id,user_id').eq('id', activityId).eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (!data) return reject('activityId does not belong to this workspace.');
    const { data: day, error: dayError } = await db.from('trip_days').select('trip_id').eq('id', data.trip_day_id).maybeSingle();
    if (dayError) throw dayError;
    if (!day || day.trip_id !== tripId || (tripDayId && data.trip_day_id !== tripDayId)) reject('activityId must belong to the selected Trip and trip day.');
  }
}

export async function listTravelRecords(userId: string, input: { tripId: string; limit?: number }, db: DbClient = supabaseAdmin) {
  if (!UUID.test(input.tripId)) reject('tripId must be a valid UUID.');
  const limit = input.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) reject('limit must be an integer from 1 to 200.');
  await ownedTrip(db, userId, input.tripId);
  const { data, error } = await db.from('travel_documents').select('id,trip_id,trip_day_id,activity_id,record_kind,doc_type,title,body,reference_code,carrier,location_text,starts_at,ends_at,storage_path,original_filename,source,booking_status,evidence_status,provider_name,status_note,status_updated_at,evidence_checked_at,created_at,updated_at')
    .eq('user_id', userId).eq('trip_id', input.tripId).order('starts_at', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true }).limit(limit);
  if (error) throw error;
  return { tripId: input.tripId, records: data ?? [], returnedCount: data?.length ?? 0, limit, mayBeTruncated: (data?.length ?? 0) === limit, readOnly: true };
}

export async function createTravelRecord(userId: string, input: {
  requestId: string; tripId: string; tripDayId?: string | null; activityId?: string | null;
  recordKind: TravelRecordKind; docType: TravelDocType; title: string; body?: string | null;
  referenceCode?: string | null; carrier?: string | null; locationText?: string | null;
  startsAt?: string | null; endsAt?: string | null; bookingStatus?: TravelBookingStatus; providerName?: string | null; statusNote?: string | null;
}, db: DbClient = supabaseAdmin) {
  if (!UUID.test(input.requestId) || !UUID.test(input.tripId)) reject('requestId and tripId must be valid UUIDs.');
  if (!KINDS.includes(input.recordKind) || !DOC_TYPES.includes(input.docType)) reject('recordKind or docType is unsupported.');
  const bookingStatus = input.bookingStatus ?? 'unconfirmed';
  if (!TRAVEL_BOOKING_STATUSES.includes(bookingStatus)) reject('bookingStatus is unsupported.');
  const title = validateText(input.title, 'title', 200, true) as string;
  const body = validateText(input.body, 'body', 12000);
  const referenceCode = validateText(input.referenceCode, 'referenceCode', 120);
  const carrier = validateText(input.carrier, 'carrier', 120);
  const locationText = validateText(input.locationText, 'locationText', 500);
  const providerName = validateText(input.providerName, 'providerName', 160);
  const statusNote = validateText(input.statusNote, 'statusNote', 1200);
  const startsAt = validateTimestamp(input.startsAt, 'startsAt');
  const endsAt = validateTimestamp(input.endsAt, 'endsAt');
  if (startsAt && endsAt && Date.parse(endsAt) < Date.parse(startsAt)) reject('endsAt cannot precede startsAt.');
  await ownedTrip(db, userId, input.tripId);
  await validateLinks(db, userId, input.tripId, input.tripDayId, input.activityId);
  const payload = { trip_id: input.tripId, trip_day_id: input.tripDayId ?? null, activity_id: input.activityId ?? null, record_kind: input.recordKind, doc_type: input.docType, title: title.trim(), body: body ?? null, reference_code: referenceCode ?? null, carrier: carrier ?? null, location_text: locationText ?? null, starts_at: startsAt ?? null, ends_at: endsAt ?? null, booking_status: bookingStatus, evidence_status: 'unverified', provider_name: providerName ?? null, status_note: statusNote ?? null, source: 'manual' };
  const { data: existing, error: lookupError } = await db.from('travel_documents').select('id,user_id,trip_id,trip_day_id,activity_id,record_kind,doc_type,title,body,reference_code,carrier,location_text,starts_at,ends_at,source,booking_status,evidence_status,provider_name,status_note').eq('id', input.requestId).eq('user_id', userId).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) {
    const lifecycleMutable = new Set(['booking_status','evidence_status','status_note']);
    const same = Object.entries(payload).filter(([key]) => !lifecycleMutable.has(key)).every(([key, value]) => (existing as Record<string, unknown>)[key] === value);
    if (!same) reject('This requestId was already used for different Travel record details.');
    return { record: existing, alreadyExisted: true, verified: true };
  }
  const { data, error } = await db.from('travel_documents').insert({ id: input.requestId, user_id: userId, ...payload })
    .select('id,trip_id,trip_day_id,activity_id,record_kind,doc_type,title,body,reference_code,carrier,location_text,starts_at,ends_at,source,booking_status,evidence_status,provider_name,status_note,status_updated_at,evidence_checked_at,created_at,updated_at').single();
  if (error) {
    if (error.code === '23505') reject('This requestId was concurrently used. Read the Trip records before retrying.');
    throw error;
  }
  if (!data) throw new Error('Travel record insert returned no record.');
  return { record: data, alreadyExisted: false, verified: true };
}

export async function reviseTravelRecord(userId: string, input: {
  recordId: string; expectedUpdatedAt: string; changes: Partial<{
    tripDayId: string | null; activityId: string | null; recordKind: TravelRecordKind; docType: TravelDocType;
    title: string; body: string | null; referenceCode: string | null; carrier: string | null;
    locationText: string | null; startsAt: string | null; endsAt: string | null; bookingStatus: TravelBookingStatus; providerName: string | null; statusNote: string | null;
  }>;
}, db: DbClient = supabaseAdmin) {
  if (!UUID.test(input.recordId) || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) reject('recordId and expectedUpdatedAt are required.');
  const allowed = ['tripDayId','activityId','recordKind','docType','title','body','referenceCode','carrier','locationText','startsAt','endsAt','bookingStatus','providerName','statusNote'];
  if (!input.changes || Object.keys(input.changes).length === 0 || Object.keys(input.changes).some((key) => !allowed.includes(key))) reject('Supply at least one supported Travel record change.');
  const { data: current, error: readError } = await db.from('travel_documents').select('*').eq('id', input.recordId).eq('user_id', userId).maybeSingle();
  if (readError) throw readError;
  if (!current) reject('Travel record was not found in this workspace.');
  if (current.updated_at !== input.expectedUpdatedAt) reject('Travel record changed since it was read. Refresh it before retrying.');
  const c = input.changes;
  const patch: Record<string, unknown> = {};
  if (c.recordKind !== undefined && !KINDS.includes(c.recordKind)) reject('recordKind is unsupported.');
  if (c.bookingStatus !== undefined) {
    if (!TRAVEL_BOOKING_STATUSES.includes(c.bookingStatus)) reject('bookingStatus is unsupported.');
    const transition = validateTravelBookingTransition(current.booking_status ?? 'unconfirmed', c.bookingStatus);
    if (!transition.ok) reject(transition.reason);
    if (c.bookingStatus !== current.booking_status) {
      patch.booking_status = c.bookingStatus;
      patch.status_updated_at = new Date().toISOString();
    }
  }
  if (c.providerName !== undefined) patch.provider_name = validateText(c.providerName, 'providerName', 160);
  if (c.statusNote !== undefined) patch.status_note = validateText(c.statusNote, 'statusNote', 1200);
  if (c.docType !== undefined && !DOC_TYPES.includes(c.docType)) reject('docType is unsupported.');
  if (c.tripDayId !== undefined) patch.trip_day_id = c.tripDayId;
  if (c.activityId !== undefined) patch.activity_id = c.activityId;
  if (c.recordKind !== undefined) patch.record_kind = c.recordKind;
  if (c.docType !== undefined) patch.doc_type = c.docType;
  for (const [key, column, max, required] of [['title','title',200,true],['body','body',12000,false],['referenceCode','reference_code',120,false],['carrier','carrier',120,false],['locationText','location_text',500,false]] as const) {
    if (c[key] !== undefined) patch[column] = validateText(c[key], key, max, required);
  }
  if (c.startsAt !== undefined) patch.starts_at = validateTimestamp(c.startsAt, 'startsAt');
  if (c.endsAt !== undefined) patch.ends_at = validateTimestamp(c.endsAt, 'endsAt');
  const nextStarts = ('starts_at' in patch ? patch.starts_at : current.starts_at) as string | null;
  const nextEnds = ('ends_at' in patch ? patch.ends_at : current.ends_at) as string | null;
  if (nextStarts && nextEnds && Date.parse(nextEnds) < Date.parse(nextStarts)) reject('endsAt cannot precede startsAt.');
  const nextDay = ('trip_day_id' in patch ? patch.trip_day_id : current.trip_day_id) as string | null;
  const nextActivity = ('activity_id' in patch ? patch.activity_id : current.activity_id) as string | null;
  await validateLinks(db, userId, current.trip_id, nextDay, nextActivity);
  const { data, error } = await db.from('travel_documents').update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', input.recordId).eq('user_id', userId).eq('updated_at', input.expectedUpdatedAt)
    .select('id,trip_id,trip_day_id,activity_id,record_kind,doc_type,title,body,reference_code,carrier,location_text,starts_at,ends_at,source,booking_status,evidence_status,provider_name,status_note,status_updated_at,evidence_checked_at,created_at,updated_at').maybeSingle();
  if (error) throw error;
  if (!data) reject('Travel record changed while it was being saved. Refresh it before retrying.');
  return { record: data, alreadyApplied: false, verified: true };
}
