'use client';

import { useMemo, useState } from 'react';
import type { Job } from '@/lib/jobTypes';
import type { CommitmentKind, CommitmentStatus } from '@/lib/meetingTypes';
import {
  DETAIL_LIMITS,
  normalizeCommitmentDetails,
  readCommitmentDetails,
  type CommitmentDetailKey,
  type CommitmentDetails,
} from '@/lib/meetings/commitmentDetails';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import { MagneticButton, RollingLabel, SentState, ShimmerText, StateSwap, celebrateSuccess, useErrorShake } from '@/lib/ui/motion';

export type MeetingRevision = {
  text: string;
  kind: CommitmentKind;
  status: CommitmentStatus;
  durationMins: number;
  startTime: string | null;
  plannedDate?: string | null;
  jobId: string | null;
  locationText: string | null;
  lat: number | null;
  lng: number | null;
  details: CommitmentDetails;
};

function localDateValue(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function localTimeValue(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function localDateTimeIso(dateValue: string, timeValue: string | null): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!match) return null;
  const time = (timeValue ?? '').match(/^(\d{1,2}):(\d{2})$/);
  const value = new Date(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    time ? Number(time[1]) : 0, time ? Number(time[2]) : 0, 0, 0,
  );
  return Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

type MeetingEditRecord = {
  id: string;
  text: string;
  duration_mins: number;
  start_time: string | null;
  planned_date?: string | null;
  job_id?: string | null;
  kind?: CommitmentKind | null;
  status?: CommitmentStatus | null;
  location_text?: string | null;
  lat?: number | null;
  lng?: number | null;
  details?: CommitmentDetails | null;
  updated_at?: string;
};

type DetailField = {
  key: CommitmentDetailKey;
  label: string;
  placeholder: string;
  type?: 'text' | 'url' | 'tel';
  multiline?: boolean;
};

function detailFields(kind: CommitmentKind): DetailField[] {
  const briefLabel = kind === 'call' || kind === 'meeting' ? 'Agenda' : 'Brief';
  const briefPlaceholder =
    kind === 'call' ? 'What do you need to cover on the call?'
      : kind === 'meeting' ? 'What do you want to cover?'
        : kind === 'inspection' ? 'What are you checking?'
          : kind === 'appointment' ? 'Anything to know before the visit?'
            : kind === 'booking' ? 'Anything to remember before you go?'
              : kind === 'event' ? 'What is this event about?'
                : 'What do you need to remember?';
  const brief: DetailField = {
    key: 'brief',
    label: briefLabel,
    placeholder: briefPlaceholder,
    multiline: true,
  };

  if (kind === 'call') {
    return [
      { key: 'phone', label: 'Phone number', placeholder: '+44 7700 900000', type: 'tel' },
      { key: 'joinUrl', label: 'Join link', placeholder: 'https://…', type: 'url' },
      brief,
    ];
  }
  if (kind === 'appointment' || kind === 'inspection') {
    return [
      { key: 'arrivalWindow', label: 'Arrival window', placeholder: 'e.g. 08:45–09:00' },
      { key: 'travelNote', label: 'Travel note', placeholder: 'e.g. Leave by 08:10; parking on site' },
      { key: 'accessNote', label: 'Access note', placeholder: 'Gate code, entrance or site contact' },
      brief,
    ];
  }
  if (kind === 'booking') {
    return [
      { key: 'reference', label: 'Booking reference', placeholder: 'Confirmation or reference' },
      { key: 'provider', label: 'Provider', placeholder: 'Who the booking is with' },
      { key: 'cost', label: 'Cost', placeholder: 'e.g. £85 or Paid' },
      { key: 'bookingUrl', label: 'Booking link', placeholder: 'https://…', type: 'url' },
      brief,
    ];
  }
  return [brief];
}

function detailSectionTitle(kind: CommitmentKind): string {
  if (kind === 'call') return 'Call details';
  if (kind === 'appointment' || kind === 'inspection') return 'Visit details';
  if (kind === 'booking') return 'Booking details';
  return 'Brief';
}

export default function MeetingEditSheet(props: {
  meeting: MeetingEditRecord;
  jobs: Job[];
  saving: boolean;
  onClose: () => void;
  onSave: (revision: MeetingRevision) => Promise<boolean | void>;
}) {
  const { meeting, jobs, saving, onClose, onSave } = props;
  const dialogRef = useDialogA11y(onClose);
  const [text, setText] = useState(meeting.text);
  const [kind, setKind] = useState<CommitmentKind>(meeting.kind ?? 'meeting');
  const [status, setStatus] = useState<CommitmentStatus>(meeting.status ?? 'scheduled');
  const [dateValue, setDateValue] = useState(meeting.planned_date ?? localDateValue(meeting.start_time));
  const [timeValue, setTimeValue] = useState(localTimeValue(meeting.start_time));
  const [duration, setDuration] = useState(String(meeting.duration_mins || 30));
  const [jobId, setJobId] = useState(meeting.job_id ?? '');
  const [location, setLocation] = useState(meeting.location_text ?? '');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    meeting.lat != null && meeting.lng != null ? { lat: meeting.lat, lng: meeting.lng } : null
  );
  // One object holds every kind's facts. Changing Type only swaps the visible
  // fields; hidden values stay here and are still sent with the save.
  const [details, setDetails] = useState<CommitmentDetails>(() => readCommitmentDetails(meeting.details));
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const errorShake = useErrorShake(error);
  const kindLabels = useMemo(() => ({
    appointment: 'Appointment', meeting: 'Meeting', call: 'Call',
    inspection: 'Inspection', event: 'Event', booking: 'Booking', other: 'Other',
  }), []);
  const fields = detailFields(kind);

  function setDetail(key: CommitmentDetailKey, value: string) {
    setDetails((current) => ({ ...current, [key]: value }));
  }

  async function submit() {
    const mins = Number(duration);
    if (!text.trim()) return setError('Give this commitment a title.');
    if (!Number.isInteger(mins) || mins < 1 || mins > 1440) return setError('Duration must be between 1 and 1440 minutes.');
    if (dateValue && !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return setError('Choose a valid date.');
    if (timeValue && !/^\d{1,2}:\d{2}$/.test(timeValue)) return setError('Choose a valid time.');
    const checked = normalizeCommitmentDetails(details);
    if (!checked.ok) return setError(checked.error);
    setError('');
    const hasFixedTime = Boolean(dateValue && timeValue);
    const saved = await onSave({
      text: text.trim(),
      kind,
      status,
      durationMins: mins,
      startTime: hasFixedTime ? localDateTimeIso(dateValue, timeValue) : null,
      plannedDate: dateValue && !timeValue ? dateValue : null,
      jobId: jobId || null,
      locationText: location.trim() || null,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      details: checked.value,
    });
    if (saved === false) return;
    celebrateSuccess();
    setSent(true);
    window.setTimeout(() => onClose(), 600);
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={dialogRef} className="capture-sheet new-meeting-sheet commitment-edit-sheet" role="dialog" aria-modal="true" aria-label="Edit commitment" onClick={(event) => event.stopPropagation()}>
        <div className="task-detail-header ins-detail-sheet-header" style={{ marginBottom: 0 }}>
          <div className="settings-panel-title">Commitment details</div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>
        <div className="commitment-edit-body">
          <label className="settings-label" htmlFor="commitment-edit-title">Title</label>
          <input id="commitment-edit-title" value={text} onChange={(event) => setText(event.target.value)} />

          <div className="commitment-edit-grid">
            <div>
              <label className="settings-label" htmlFor="commitment-edit-kind">Type</label>
              <select id="commitment-edit-kind" value={kind} onChange={(event) => setKind(event.target.value as CommitmentKind)}>
                {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="settings-label" htmlFor="commitment-edit-status">Status</label>
              <select id="commitment-edit-status" value={status} onChange={(event) => setStatus(event.target.value as CommitmentStatus)}>
                <option value="scheduled">Scheduled</option><option value="tentative">Tentative</option>
                <option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No-show</option>
              </select>
            </div>
          </div>

          <div className="commitment-edit-grid">
            <div>
              <label className="settings-label" htmlFor="commitment-edit-date">Date</label>
              <input id="commitment-edit-date" type="date" value={dateValue} onChange={(event) => setDateValue(event.target.value)} />
            </div>
            <div>
              <label className="settings-label" htmlFor="commitment-edit-time">Time (optional)</label>
              <input id="commitment-edit-time" type="time" value={timeValue} onChange={(event) => setTimeValue(event.target.value)} placeholder="No fixed time" />
            </div>
          </div>
          <p className="settings-help">Leave Time empty for “No fixed time”.</p>

          <label className="settings-label" htmlFor="commitment-edit-duration">Duration (minutes)</label>
          <input id="commitment-edit-duration" type="number" min="1" max="1440" value={duration} onChange={(event) => setDuration(event.target.value)} />

          <label className="settings-label" htmlFor="commitment-edit-job">Related job</label>
          <select id="commitment-edit-job" value={jobId} onChange={(event) => setJobId(event.target.value)}>
            <option value="">No job linked</option>
            {jobs.map((job) => <option key={job.id} value={job.id}>{job.name}</option>)}
          </select>

          <label className="settings-label" htmlFor="commitment-edit-location">Location</label>
          <LocationAutocomplete
            id="commitment-edit-location"
            aria-label="Location"
            value={location}
            placeholder="Address, venue or call location"
            onChange={(value) => { setLocation(value); setCoords(null); }}
            onPlaceSelected={(place) => {
              setLocation(place.formattedAddress);
              setCoords({ lat: place.lat, lng: place.lng });
            }}
          />

          <fieldset className="commitment-edit-details">
            <legend>{detailSectionTitle(kind)}</legend>
            {fields.map((field) => (
              <div key={field.key} className="commitment-edit-field">
                <label className="settings-label" htmlFor={`commitment-edit-${field.key}`}>{field.label}</label>
                {field.multiline ? (
                  <textarea
                    id={`commitment-edit-${field.key}`}
                    value={details[field.key] ?? ''}
                    maxLength={DETAIL_LIMITS[field.key]}
                    placeholder={field.placeholder}
                    rows={3}
                    onChange={(event) => setDetail(field.key, event.target.value)}
                  />
                ) : (
                  <input
                    id={`commitment-edit-${field.key}`}
                    type={field.type ?? 'text'}
                    value={details[field.key] ?? ''}
                    maxLength={DETAIL_LIMITS[field.key]}
                    placeholder={field.placeholder}
                    inputMode={field.type === 'tel' ? 'tel' : undefined}
                    onChange={(event) => setDetail(field.key, event.target.value)}
                  />
                )}
              </div>
            ))}
          </fieldset>

          {error ? <p className={`commitment-edit-error ${errorShake}`} role="alert">{error}</p> : null}
        </div>
        <div className="capture-row commitment-edit-actions">
          <MagneticButton type="button" className="btn btn-steel" style={{ flex: 1 }} disabled={saving || sent} onClick={() => void submit()}><StateSwap swapKey={saving ? 'saving' : sent ? 'sent' : 'idle'}>{saving ? <ShimmerText>Saving…</ShimmerText> : sent ? <SentState label="Saved" /> : <RollingLabel label="Save commitment" />}</StateSwap></MagneticButton>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
