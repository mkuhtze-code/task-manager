'use client';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import SharedEmptyState from '@/components/SharedEmptyState';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import InfoTip from '@/components/InfoTip';
import TravelDisruptionPanel from '@/components/travel/TravelDisruptionPanel';

/**
 * Trip vault — store flights, bookings, tickets, emails, notes on a trip.
 * Work-oriented by default; independent travel evidence store.
 * Flights can auto-create an itinerary activity on a matching trip day.
 * Optional file attach → Supabase Storage (travel-docs).
 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { requestConfirm } from '@/lib/ui/confirm';
import { TRAVEL_BOOKING_STATUSES, validateTravelBookingTransition, type TravelBookingStatus } from '@/lib/travel/travelBookingLifecycle';
import { PlusIcon, TrashIcon } from '@/components/icons';
import {
  TRAVEL_DOC_TYPE_OPTIONS,
  buildFlightActivityDraft,
  buildStayActivityDraft,
  combineLocalDateAndTime,
  docTypeLabel,
  inferTravelRecordKind,
  travelRecordKindLabel,
  extractFlightSchedule,
  formatVaultWhen,
  interpretTravelPaste,
  matchTripDayForFlight,
  findMatchingFlightActivity,
  findMatchingStayActivity,
  sortTravelDocumentsForTimeline,
  type TravelDocType,
  type TravelDocument,
  type TripDayRef,
} from '@/lib/travel/travelDocuments';
import {
  removeTravelVaultFile,
  signedUrlForTravelVaultFile,
  uploadTravelVaultFile,
} from '@/lib/travel/travelVaultStorage';

const BOOKING_STATUS_LABELS: Record<string, string> = {
  unconfirmed: 'Not confirmed',
  held: 'Held',
  confirmed: 'Confirmed',
  changed: 'Changed',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

const EVIDENCE_STATUS_LABELS: Record<string, string> = {
  unverified: 'Not verified',
  documented: 'Document attached',
  provider_verified: 'Confirmed by provider',
  disputed: 'Disputed',
  stale: 'Needs checking',
};

function bookingStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Not confirmed';
  return BOOKING_STATUS_LABELS[status] ?? 'Status not set';
}

function evidenceStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Not verified';
  return EVIDENCE_STATUS_LABELS[status] ?? 'Not verified';
}

type Props = {
  tripId: string;
  tripName: string;
  userId: string;
  timeZone: string;
  /** Trip days for matching flight date → itinerary day */
  tripDays?: TripDayRef[];
  onClose: () => void;
  /** Fired after a flight activity is created so the trip page can refresh */
  onItineraryChanged?: (info: {
    activityId: string;
    tripDayId: string;
    dayDate: string;
  }) => void;
};

export default function TravelVaultSheet({
  tripId,
  tripName,
  userId,
  timeZone,
  tripDays = [],
  onClose,
  onItineraryChanged,
}: Props) {
  const [docs, setDocs] = useState<TravelDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [paste, setPaste] = useState('');
  const [docType, setDocType] = useState<TravelDocType>('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [reference, setReference] = useState('');
  const [carrier, setCarrier] = useState('');
  const [place, setPlace] = useState('');
  const [checkoutDate, setCheckoutDate] = useState('');
  const [addStayToItinerary, setAddStayToItinerary] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  /** Flights stay in the vault unless explicitly connected to the itinerary. */
  const [addToItinerary, setAddToItinerary] = useState(false);
  const [shapeDay, setShapeDay] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const dialogRef = useDialogA11y(onClose);
  const [file, setFile] = useState<File | null>(null);
  /** Expanded vault row id — full body / actions */
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** Event timing — date (YYYY-MM-DD) + local clocks HH:MM */
  const [eventDate, setEventDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('travel_documents')
      .select('*')
      .eq('trip_id', tripId)
      .order('created_at', { ascending: false });
    if (err) {
      console.error('Could not load travel vault documents', err);
      setError('Could not load this trip vault. Check your connection and try again.');
      setDocs([]);
    } else {
      setError('');
      setDocs((data as TravelDocument[]) || []);
    }
    setLoading(false);
  }, [tripId]);

  useEffect(() => {
    load();
  }, [load]);

  function applyPaste() {
    const parsed = interpretTravelPaste(paste);
    setDocType(parsed.doc_type);
    setTitle(parsed.title);
    setBody(parsed.body || paste);
    if (parsed.reference_code) setReference(parsed.reference_code);
    if (parsed.carrier) setCarrier(parsed.carrier);
    if (parsed.doc_type === 'flight') {
      setAddToItinerary(false);
      setShapeDay(false);
    }
    const sched = extractFlightSchedule(paste, {
      tripDays,
      todayYmd: new Date().toISOString().slice(0, 10),
    });
    if (sched.departTime) setStartTime(sched.departTime);
    if (sched.arriveTime) setEndTime(sched.arriveTime);
    if (sched.dateYmd) setEventDate(sched.dateYmd);
    else if (tripDays.length === 1) setEventDate(tripDays[0].date);
  }

  function resetForm() {
    setPaste('');
    setTitle('');
    setBody('');
    setReference('');
    setCarrier('');
    setPlace('');
    setCheckoutDate('');
    setAddStayToItinerary(false);
    setDocType('note');
    setAddToItinerary(false);
    setShapeDay(false);
    setFile(null);
    setEventDate('');
    setStartTime('');
    setEndTime('');
  }

  async function saveDoc() {
    const t =
      title.trim() ||
      (paste.trim() ? interpretTravelPaste(paste).title : '') ||
      (file ? file.name.replace(/\.[^.]+$/, '') : '');
    if (!t) {
      setError('Give this a short title (or attach a file)');
      return;
    }
    setSaving(true);
    setError('');
    setStatusMsg(null);

    const bodyText = body.trim() || paste.trim() || null;
    const scheduleSource = bodyText || t;
    let schedule =
      docType === 'flight'
        ? extractFlightSchedule(scheduleSource, {
            tripDays,
            todayYmd: new Date().toISOString().slice(0, 10),
          })
        : null;

    const formDate = eventDate.trim() || schedule?.dateYmd || null;
    const formStart = startTime.trim() || schedule?.departTime || null;
    const formEnd = endTime.trim() || schedule?.arriveTime || null;
    if (schedule) {
      schedule = { ...schedule, dateYmd: formDate, departTime: formStart, arriveTime: formEnd };
    }

    const starts_at = combineLocalDateAndTime(
      formDate,
      formStart || (docType === 'booking' ? '15:00' : null)
    );
    const ends_at = combineLocalDateAndTime(
      docType === 'booking' ? checkoutDate.trim() || formDate : formDate,
      formEnd || (docType === 'booking' && checkoutDate.trim() ? '11:00' : null)
    );

    // Resolve existing evidence first so re-saving it can reuse its activity link.
    const { data: existingDocs, error: docsLookupError } = await supabase
      .from('travel_documents')
      .select('id,activity_id,trip_day_id,storage_path,original_filename,reference_code,title,doc_type,location_text')
      .eq('trip_id', tripId)
      .eq('doc_type', docType);
    if (docsLookupError) {
      console.error('Could not check existing vault evidence', docsLookupError);
      setSaving(false);
      setError('Could not check existing vault evidence. Check your connection and try again.');
      return;
    }
    const existingDoc = ((existingDocs || []) as Array<{
      id: string;
      activity_id: string | null;
      trip_day_id: string | null;
      storage_path: string | null;
      original_filename: string | null;
      reference_code: string | null;
      title: string;
      doc_type: TravelDocType;
      location_text: string | null;
    }>).find((doc) =>
      reference.trim()
        ? doc.reference_code?.trim().toLowerCase() === reference.trim().toLowerCase()
        : doc.title.trim().toLowerCase() === t.trim().toLowerCase()
    ) || null;

    const location_text =
      docType === 'flight' && schedule?.origin && schedule?.destination
        ? `${schedule.origin} → ${schedule.destination}`
        : place.trim() || existingDoc?.location_text || null;

    let activityId: string | null = null;
    let tripDayId: string | null = null;
    let matchedDay: TripDayRef | null = null;
    const { data: tripActivities, error: activitiesLookupError } = tripDays.length
      ? await supabase
          .from('activities')
          .select('id,text,fixed_time,order_index,trip_day_id,activity_type,stop_kind,status')
          .in('trip_day_id', tripDays.map((day) => day.id))
      : { data: [], error: null };
    if (activitiesLookupError) {
      console.error('Could not check existing itinerary links', activitiesLookupError);
      setSaving(false);
      setError('Could not check existing itinerary links. Check your connection and try again.');
      return;
    }
    const existingActs = (tripActivities || []) as Array<{
      id: string;
      text: string;
      fixed_time: string | null;
      order_index: number;
      trip_day_id: string;
      activity_type: string;
      stop_kind: string | null;
      status: 'pending' | 'done';
    }>;

    if (docType === 'flight' && (addToItinerary || shapeDay) && tripDays.length > 0) {
      matchedDay = matchTripDayForFlight(tripDays, formDate);
      if (matchedDay) tripDayId = matchedDay.id;
      if (matchedDay && addToItinerary) {
        const draft = buildFlightActivityDraft(
          t,
          schedule ?? {
            flightNumber: null,
            origin: null,
            destination: null,
            departTime: formStart,
            arriveTime: formEnd,
            dateYmd: formDate,
            estimateMins: 150,
          },
          { carrier: carrier.trim() || null, reference: reference.trim() || null }
        );
        const existingFlight = findMatchingFlightActivity(
          existingActs,
          existingDoc?.activity_id,
          schedule?.flightNumber,
          draft.text
        );
        const maxOrderForDay = existingActs
          .filter((row) => row.trip_day_id === matchedDay!.id && row.id !== existingFlight?.id)
          .reduce((max, row) => Math.max(max, row.order_index || 0), 0);
        const activityPayload = {
          text: draft.text,
          activity_type: draft.activity_type,
          estimate_mins: draft.estimate_mins,
          drive_mins_to_next: draft.drive_mins_to_next,
          location_text: draft.location_text,
          time_type: formStart ? 'fixed' : draft.time_type,
          fixed_time: formStart || draft.fixed_time,
          stop_kind: draft.stop_kind,
          presence: formStart ? 'fixed' : draft.presence,
          status: existingFlight?.status ?? 'pending',
          trip_day_id: matchedDay.id,
          order_index: existingFlight && existingFlight.trip_day_id === matchedDay.id
            ? existingFlight.order_index
            : maxOrderForDay + 1,
        };
        const { data: actRow, error: actErr } = existingFlight
          ? await supabase.from('activities').update(activityPayload).eq('id', existingFlight.id).select('id').single()
          : await supabase.from('activities').insert({ ...activityPayload, user_id: userId }).select('id').single();
        if (actErr || !actRow) {
          console.error('Could not add flight to itinerary', actErr);
          setSaving(false);
          setError('Could not add the flight to the itinerary. Nothing was saved. Try again.');
          return;
        }
        activityId = (actRow as { id: string }).id;
        tripDayId = matchedDay.id;
      }
    } else if (docType === 'booking') {
      matchedDay = formDate ? tripDays.find((day) => day.date === formDate) || null : null;
      if (matchedDay) tripDayId = matchedDay.id;
      if (addStayToItinerary && matchedDay) {
        const draft = buildStayActivityDraft(t, location_text);
        const existingStay = findMatchingStayActivity(existingActs, existingDoc?.activity_id, draft.text);
        const maxOrderForDay = existingActs
          .filter((row) => row.trip_day_id === matchedDay!.id && row.id !== existingStay?.id)
          .reduce((max, row) => Math.max(max, row.order_index || 0), 0);
        const stayPayload = {
          text: draft.text,
          activity_type: draft.activity_type,
          estimate_mins: draft.estimate_mins,
          drive_mins_to_next: draft.drive_mins_to_next,
          location_text: draft.location_text,
          time_type: draft.time_type,
          fixed_time: draft.fixed_time,
          stop_kind: draft.stop_kind,
          presence: draft.presence,
          status: existingStay?.status ?? 'pending',
          trip_day_id: matchedDay.id,
          order_index: existingStay && existingStay.trip_day_id === matchedDay.id
            ? existingStay.order_index
            : maxOrderForDay + 1,
        };
        const { data: actRow, error: actErr } = existingStay
          ? await supabase.from('activities').update(stayPayload).eq('id', existingStay.id).select('id').single()
          : await supabase.from('activities').insert({ ...stayPayload, user_id: userId }).select('id').single();
        if (actErr || !actRow) {
          console.error('Could not add stay to itinerary', actErr);
          setSaving(false);
          setError('Could not add the stay to the itinerary. Nothing was saved. Try again.');
          return;
        }
        activityId = (actRow as { id: string }).id;
      }
    } else if (formDate) {
      const day = tripDays.find((candidate) => candidate.date === formDate);
      if (day) tripDayId = day.id;
    }

    let storagePath: string | null = null;
    let originalFilename: string | null = null;
    if (file) {
      const up = await uploadTravelVaultFile(supabase, { userId, tripId, file });
      if (!up.ok) {
        console.error('Could not upload travel vault file', up.error);
        setSaving(false);
        setError('Could not upload that file. Check your connection and try again.');
        return;
      }
      storagePath = up.storagePath;
      originalFilename = up.originalFilename;
    }

    const source = file ? 'upload' : paste.trim() ? 'paste' : 'manual';
    const documentPayload = {
      user_id: userId,
      trip_id: tripId,
      doc_type: docType,
      record_kind: inferTravelRecordKind(docType, [t, bodyText, place].join(' ')),
      title: t,
      body: bodyText,
      reference_code: reference.trim() || null,
      carrier: carrier.trim() || null,
      location_text,
      starts_at,
      ends_at,
      trip_day_id: tripDayId,
      activity_id: activityId,
      storage_path: storagePath ?? existingDoc?.storage_path ?? null,
      original_filename: originalFilename ?? existingDoc?.original_filename ?? null,
      source,
      provider_name: carrier.trim() || null,
      evidence_status: file || existingDoc?.storage_path ? 'documented' : 'unverified',
      updated_at: new Date().toISOString(),
    };
    const { error: err } = existingDoc
      ? await supabase.from('travel_documents').update(documentPayload).eq('id', existingDoc.id)
      : await supabase.from('travel_documents').insert(documentPayload);

    setSaving(false);
    if (err) {
      console.error('Could not save travel vault document', err);
      if (storagePath) await removeTravelVaultFile(supabase, storagePath);
      setError('Could not save this travel document. Check your connection and try again.');
      return;
    }
    if (existingDoc?.storage_path && storagePath && existingDoc.storage_path !== storagePath) {
      await removeTravelVaultFile(supabase, existingDoc.storage_path);
    }

    if (docType === 'flight' && shapeDay && matchedDay) {
      const orderedDays = [...tripDays].sort((a, b) => a.date.localeCompare(b.date));
      const isFirstDay = matchedDay.date === orderedDays[0]?.date;
      const isLastDay = matchedDay.date === orderedDays[orderedDays.length - 1]?.date;
      const dayPatch: Record<string, string | null> = {};
      if (isFirstDay && formEnd) dayPatch.arrival_time = formEnd;
      if (isLastDay && formStart) dayPatch.departure_time = formStart;
      if (Object.keys(dayPatch).length) {
        const { error: anchorError } = await supabase.from('trip_days').update(dayPatch).eq('id', matchedDay.id);
        if (anchorError) {
          console.error('Flight saved but day window could not be updated', anchorError);
          setError('Flight saved, but the day time could not be updated. Open the day and check its start or end time.');
        }
      }
    }

    const bits: string[] = [];
    if (activityId && matchedDay) {
      bits.push(`${docType === 'flight' ? 'Flight' : 'Stay'} on itinerary · ${matchedDay.date}${formStart ? ` at ${formStart}` : ''}`);
      onItineraryChanged?.({ activityId, tripDayId: matchedDay.id, dayDate: matchedDay.date });
    } else if (docType === 'flight' && addToItinerary && tripDays.length === 0) {
      bits.push('Saved — no trip days yet, so nothing on the itinerary');
    } else if (docType === 'booking' && addStayToItinerary && !matchedDay) {
      bits.push('Saved to vault — choose a check-in date within this trip to add a stay stop');
    }
    if (storagePath) bits.push(`File attached: ${originalFilename}`);
    if (bits.length) setStatusMsg(bits.join(' · '));

    setAdding(false);
    resetForm();
    await load();
  }
  async function updateBookingStatus(doc: TravelDocument, nextStatus: TravelBookingStatus) {
    const currentStatus = doc.booking_status ?? 'unconfirmed';
    const transition = validateTravelBookingTransition(currentStatus, nextStatus);
    if (!transition.ok) {
      setError(`This booking cannot move from ${bookingStatusLabel(currentStatus)} to ${bookingStatusLabel(nextStatus)}. Choose another status.`);
      return;
    }
    if (currentStatus === nextStatus) return;
    setStatusUpdatingId(doc.id); setError('');
    const response = await fetch(`/api/travel/records/${encodeURIComponent(doc.id)}/lifecycle`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedUpdatedAt: doc.updated_at, bookingStatus: nextStatus, confirmed: true }),
    });
    const result = await response.json();
    setStatusUpdatingId(null);
    if (!response.ok || !result.record) {
      console.error('Could not update travel record status', result);
      setError('Could not update the booking status. Check your connection and try again.');
      return;
    }
    setDocs((previous) => previous.map((item) => item.id === doc.id ? result.record as TravelDocument : item));
    setStatusMsg('Booking status updated. Itinerary timing was not changed.');
  }
  async function openAttachment(doc: TravelDocument) {
    if (!doc.storage_path) {
      setError('This entry has no file attached');
      return;
    }
    setError('');
    const result = await signedUrlForTravelVaultFile(supabase, doc.storage_path);
    if ('error' in result) {
      console.error('Could not open travel vault attachment', result.error);
      setError('Could not open that file. Try again in a moment.');
      return;
    }
    const opened = window.open(result.url, '_blank', 'noopener,noreferrer');
    if (!opened) {
      // Popup blocked — navigate same tab as fallback
      window.location.href = result.url;
    }
  }

  async function removeDoc(
    id: string,
    label: string,
    linkedActivityId: string | null,
    storagePath: string | null
  ) {
    const msg = linkedActivityId
      ? `Remove “${label}” from the vault? The itinerary flight stop will stay unless you delete it separately.`
      : `Remove “${label}” from this trip vault?`;
    if (!(await requestConfirm({ message: msg, title: 'Remove vault document', confirmLabel: 'Remove document', cancelLabel: 'Keep document' }))) return;
    if (storagePath) await removeTravelVaultFile(supabase, storagePath);
    await supabase.from('travel_documents').delete().eq('id', id);
    setDocs((prev) => prev.filter((d) => d.id !== id));
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="capture-sheet task-detail-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Trip vault"
      >
        <div className="task-detail-header ins-detail-sheet-header">
          <div className="settings-panel-title">Vault</div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>

        <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '0 0 12px', lineHeight: 1.4 }}>
          Flights, bookings, tickets, emails for <strong>{tripName}</strong>. Evidence for the
          trip — not a second task list.
        </p>

        {error ? (
          <p role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 8 }}>{error}</p>
        ) : null}
        {statusMsg ? (
          <p style={{ color: 'var(--ink)', fontSize: 13, marginBottom: 8, lineHeight: 1.35 }}>
            {statusMsg}
          </p>
        ) : null}

        {!adding ? (
          <button
            type="button"
            className="btn btn-steel"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 14 }}
            onClick={() => {
              setAdding(true);
              setStatusMsg(null);
              setError('');
            }}
          >
            <PlusIcon /> Add to vault
          </button>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
            <label className="field-label" htmlFor="vault-paste">Paste confirmation / email / speech</label>
            <textarea
              id="vault-paste"
              className="field-input"
              rows={4}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="e.g. NZ512 AKL→WLG 07:00 Mon · PNR ABC123"
            />
            {paste.trim() ? (
              <button type="button" className="btn-text" onClick={applyPaste}>
                Read paste into fields
              </button>
            ) : null}

            <label className="field-label" htmlFor="vault-file">Attach file (optional)</label>
            <input
              id="vault-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.txt,.eml,.doc,.docx,application/pdf,image/*"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                if (f && !title.trim()) {
                  setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 80));
                }
              }}
            />
            {file ? (
              <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: 0 }}>
                {file.name} · {(file.size / 1024).toFixed(0)} KB
                <button
                  type="button"
                  className="btn-text"
                  style={{ marginLeft: 8 }}
                  onClick={() => setFile(null)}
                >
                  Clear
                </button>
              </p>
            ) : (
              <p style={{ fontSize: 11, color: 'var(--ink-muted)', margin: 0 }}>
                PDF, image, text, or Word · max 10 MB
              </p>
            )}

            <span className="field-label">Type</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {TRAVEL_DOC_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={
                    docType === opt.value ? 'meeting-pill meeting-pill--primary' : 'meeting-pill'
                  }
                  onClick={() => {
                    setDocType(opt.value);
                    if (opt.value === 'flight') {
                      setAddToItinerary(true);
                      if (!eventDate && tripDays[0]) {
                        setEventDate(tripDays[0].date);
                        setShapeDay(true);
                      }
                    }
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {docType === 'booking' ? (
              <>
                <label className="field-label" htmlFor="vault-place">Place / accommodation</label>
                <input
                  id="vault-place"
                  className="field-input"
                  value={place}
                  onChange={(e) => setPlace(e.target.value)}
                  placeholder="Hotel, address, or accommodation"
                />
                {tripDays.length > 0 ? (
                  <label className="vault-check-row">
                    <input type="checkbox" className="motion-checkbox" checked={addStayToItinerary} onChange={(e) => setAddStayToItinerary(e.target.checked)} />
                    <span>Add as a stay stop on the check-in day</span>
                  </label>
                ) : null}
              </>
            ) : null}

            {docType === 'flight' ? (
              <>
              <label className="vault-check-row">
                <input
                  type="checkbox"
                  className="motion-checkbox"
                  checked={addToItinerary}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAddToItinerary(checked);
                    setShapeDay(checked);
                  }}
                />
                Connect flight to itinerary
                {tripDays.length === 0 ? (
                  <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>
                    (needs trip days)
                  </span>
                ) : null}
              </label>
              {tripDays.length > 0 && addToItinerary ? (
                <label className="vault-check-row">
                  <input type="checkbox" className="motion-checkbox" checked={shapeDay} onChange={(e) => setShapeDay(e.target.checked)} />
                  <span>Use flight times as this day’s boundaries <InfoTip label="About flight day boundaries">Landing opens the day after 45 minutes. Departure closes the day window.</InfoTip></span>
                </label>
              ) : null}
              </>
            ) : null}

            <label className="field-label" htmlFor="vault-title">Title</label>
            <input
              id="vault-title"
              className="field-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Flight NZ512"
            />

            <label className="field-label" htmlFor="vault-reference">Reference</label>
            <input
              id="vault-reference"
              className="field-input"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="PNR / booking ref"
            />

            <label className="field-label" htmlFor="vault-carrier">Carrier / provider</label>
            <input
              id="vault-carrier"
              className="field-input"
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              placeholder="Air New Zealand"
            />

            <span className="field-label">When</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {tripDays.length > 0 ? (
                <label className="field-label" style={{ marginBottom: 0 }}>Date (optional)
                  <select
                    className="field-input"
                    value={eventDate}
                    onChange={(e) => {
                      const value = e.target.value;
                      setEventDate(value);

                    }}
                    style={{ width: '100%' }}
                  >
                    <option value="">No date</option>
                    {tripDays.map((d) => (
                      <option key={d.id} value={d.date}>
                        {d.date}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="field-label" style={{ marginBottom: 0 }}>Date (optional)
                  <input
                    className="field-input"
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </label>
              )}
              {docType === 'booking' ? (
                <label className="field-label" style={{ marginBottom: 0, fontSize: 11 }}>Check-out (optional)
                  {tripDays.length > 0 ? (
                    <select className="field-input" value={checkoutDate} onChange={(e) => setCheckoutDate(e.target.value)} style={{ width: '100%' }}>
                      <option value="">No check-out date</option>
                      {tripDays.map((d) => <option key={d.id} value={d.date}>{d.date}</option>)}
                    </select>
                  ) : (
                    <input className="field-input" type="date" value={checkoutDate} onChange={(e) => setCheckoutDate(e.target.value)} style={{ width: '100%' }} />
                  )}
                </label>
              ) : null}
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <label style={{ flex: 1, minWidth: 0, fontSize: 11 }}>
                  <span className="field-label" style={{ fontSize: 11 }}>
                    Starts
                  </span>
                  <input
                    className="field-input"
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </label>
                <label style={{ flex: 1, minWidth: 0, fontSize: 11 }}>
                  <span className="field-label" style={{ fontSize: 11 }}>
                    Ends (optional)
                  </span>
                  <input
                    className="field-input"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </label>
              </div>
              <p style={{ fontSize: 11, color: 'var(--ink-muted)', margin: 0 }}>
                Flights, transfers, and bookings land on the itinerary at this time when you add
                them as a stop.
              </p>
            </div>

            <label className="field-label" htmlFor="vault-body">Notes / full text</label>
            <textarea
              id="vault-body"
              className="field-input"
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Optional detail"
            />

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-steel"
                disabled={saving}
                onClick={saveDoc}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                className="btn-text"
                onClick={() => {
                  setAdding(false);
                  setError('');
                  resetForm();
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <TravelDisruptionPanel tripId={tripId} timeZone={timeZone} records={docs} />

        {loading ? (
          <InstrumentLoadingState label="Loading trip documents" variant="panel" rows={3} />
        ) : docs.length === 0 ? (
          <SharedEmptyState
            className="vault-empty"
            title="Nothing stored yet"
            description="Paste a confirmation, attach a PDF, or add a flight ref. Flights and stays can also link to a day."
          />
        ) : (
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {sortTravelDocumentsForTimeline(docs).map((d) => {
              const open = expandedId === d.id;
              return (
              <li
                key={d.id}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 12px',
                  background: 'var(--paper, var(--paper))',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <button
                    type="button"
                    className="vault-doc-toggle motion-lift-tilt"
                    aria-expanded={open}
                    onClick={() => setExpandedId(open ? null : d.id)}
                    style={{ flex: 1 }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginBottom: 2 }}>
                      {docTypeLabel(d.doc_type)} · {travelRecordKindLabel(d.record_kind)}{['flight','accommodation','ground_transport','reservation','activity'].includes(d.record_kind ?? 'other') ? ` · ${bookingStatusLabel(d.booking_status)}` : ''}
                      {d.reference_code ? ` · ${d.reference_code}` : ''}
                      {d.activity_id ? ' · on itinerary' : ''}
                      {d.storage_path ? ' · file' : ''}
                      <span style={{ marginLeft: 6 }}>{open ? '▾' : '▸'}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{d.title}</div>
                    {formatVaultWhen(d.starts_at, d.ends_at) ? (
                      <div style={{ fontSize: 12, color: 'var(--ink)', marginTop: 2 }}>
                        {formatVaultWhen(d.starts_at, d.ends_at)}
                      </div>
                    ) : null}
                    {d.carrier ? (
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{d.carrier}</div>
                    ) : null}
                    {d.location_text ? (
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {d.location_text}
                      </div>
                    ) : null}
                    {d.body && !open ? (
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--ink-muted)',
                          marginTop: 4,
                          lineHeight: 1.35,
                          maxHeight: 40,
                          overflow: 'hidden',
                        }}
                      >
                        {d.body}
                      </div>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="gear-btn vault-doc-remove"
                    aria-label={`Remove ${d.title}`}
                    onClick={() =>
                      removeDoc(d.id, d.title, d.activity_id, d.storage_path)
                    }
                  >
                    <TrashIcon />
                  </button>
                </div>
                {open ? (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
{['flight','accommodation','ground_transport','reservation','activity'].includes(d.record_kind ?? 'other') ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8, marginBottom: 10 }}>
                      <label className="field-label">Booking status
                        <select className="field-input" value={d.booking_status ?? 'unconfirmed'} disabled={statusUpdatingId === d.id}
                          onChange={(event) => updateBookingStatus(d, event.target.value as TravelBookingStatus)}>
                          {TRAVEL_BOOKING_STATUSES.filter((status) => validateTravelBookingTransition(d.booking_status ?? 'unconfirmed', status).ok).map((status) => <option key={status} value={status}>{bookingStatusLabel(status)}</option>)}
                        </select>
                      </label>
                      <div><div className="field-label">Evidence</div><div style={{ fontSize: 13, paddingTop: 8, color: 'var(--ink-muted)' }}>
                        {evidenceStatusLabel(d.evidence_status ?? (d.storage_path ? 'documented' : 'unverified'))}
                      </div></div>
                    </div>
                    ) : null}
                    {d.provider_name ? <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '0 0 6px' }}>Provider · {d.provider_name}</p> : null}
                    {d.status_note ? <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '0 0 10px' }}>{d.status_note}</p> : null}
                    {d.body ? (
                      <pre
                        style={{
                          fontSize: 12,
                          color: 'var(--ink)',
                          margin: '0 0 10px',
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                          lineHeight: 1.4,
                          fontFamily: 'inherit',
                        }}
                      >
                        {d.body}
                      </pre>
                    ) : (
                      <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '0 0 10px' }}>
                        No notes on this entry.
                      </p>
                    )}
                    {d.storage_path ? (
                      <button
                        type="button"
                        className="btn btn-steel"
                        style={{ fontSize: 13, marginBottom: 6 }}
                        onClick={() => openAttachment(d)}
                      >
                        Open file
                        {d.original_filename ? ` · ${d.original_filename}` : ''}
                      </button>
                    ) : null}
                    {d.activity_id && d.trip_day_id ? (
                      <button
                        type="button"
                        className="btn-text"
                        style={{ fontSize: 13, marginTop: 4 }}
                        onClick={() => {
                          const dayDate = tripDays.find((day) => day.id === d.trip_day_id)?.date;
                          if (dayDate) {
                            onItineraryChanged?.({
                              activityId: d.activity_id!,
                              tripDayId: d.trip_day_id!,
                              dayDate,
                            });
                            onClose();
                          }
                        }}
                      >
                        View linked itinerary day
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
