'use client';

import { useMemo, useState } from 'react';
import type { Job } from '@/lib/jobTypes';
import type { CommitmentKind, CommitmentStatus } from '@/lib/meetingTypes';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import LocationAutocomplete from '@/components/LocationAutocomplete';

export type MeetingRevision = {
  text: string;
  kind: CommitmentKind;
  status: CommitmentStatus;
  durationMins: number;
  startTime: string | null;
  jobId: string | null;
  locationText: string | null;
  joinUrl: string | null;
  joinLink: string | null;
  briefDelivery: string | null;
  lat: number | null;
  lng: number | null;
};

function localInputValue(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

type MeetingEditRecord = {
  id: string;
  text: string;
  duration_mins: number;
  start_time: string | null;
  job_id?: string | null;
  kind?: CommitmentKind | null;
  status?: CommitmentStatus | null;
  location_text?: string | null;
  join_url?: string | null;
  join_link?: string | null;
  brief_delivery?: string | null;
  lat?: number | null;
  lng?: number | null;
  updated_at?: string;
};

export default function MeetingEditSheet(props: {
  meeting: MeetingEditRecord;
  jobs: Job[];
  saving: boolean;
  onClose: () => void;
  onSave: (revision: MeetingRevision) => Promise<void>;
}) {
  const { meeting, jobs, saving, onClose, onSave } = props;
  const dialogRef = useDialogA11y(onClose);
  const [text, setText] = useState(meeting.text);
  const [kind, setKind] = useState<CommitmentKind>(meeting.kind ?? 'meeting');
  const [status, setStatus] = useState<CommitmentStatus>(meeting.status ?? 'scheduled');
  const [when, setWhen] = useState(localInputValue(meeting.start_time));
  const [duration, setDuration] = useState(String(meeting.duration_mins || 30));
  const [jobId, setJobId] = useState(meeting.job_id ?? '');
  const [location, setLocation] = useState(meeting.location_text ?? '');
  const [joinUrl, setJoinUrl] = useState(meeting.join_url ?? meeting.join_link ?? '');
  const [briefDelivery, setBriefDelivery] = useState(meeting.brief_delivery ?? 'on_demand');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    meeting.lat != null && meeting.lng != null ? { lat: meeting.lat, lng: meeting.lng } : null
  );
  const [error, setError] = useState('');
  const kindLabels = useMemo(() => ({
    appointment: 'Appointment', meeting: 'Meeting', call: 'Call',
    inspection: 'Inspection', event: 'Event', booking: 'Booking', other: 'Other',
  }), []);

  async function submit() {
    const mins = Number(duration);
    if (!text.trim()) return setError('Give this commitment a title.');
    if (!Number.isInteger(mins) || mins < 1 || mins > 1440) return setError('Duration must be between 1 and 1440 minutes.');
    if (when && !Number.isFinite(new Date(when).getTime())) return setError('Choose a valid date and time.');
    setError('');
    await onSave({
      text: text.trim(),
      kind,
      status,
      durationMins: mins,
      startTime: when ? new Date(when).toISOString() : null,
      jobId: jobId || null,
      locationText: location.trim() || null,
      joinUrl: joinUrl.trim() || null,
      joinLink: joinUrl.trim() || null,
      briefDelivery: briefDelivery || null,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
    });
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={dialogRef} className="capture-sheet new-meeting-sheet" role="dialog" aria-modal="true" aria-label="Edit commitment" onClick={(event) => event.stopPropagation()}>
        <div className="task-detail-header ins-detail-sheet-header" style={{ marginBottom: 0 }}>
          <div className="settings-panel-title">Commitment details</div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>
        <label className="settings-label" htmlFor="commitment-edit-title">Title</label>
        <input id="commitment-edit-title" value={text} onChange={(event) => setText(event.target.value)} />
        <label className="settings-label" htmlFor="commitment-edit-kind">Type</label>
        <select id="commitment-edit-kind" value={kind} onChange={(event) => setKind(event.target.value as CommitmentKind)}>
          {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label className="settings-label" htmlFor="commitment-edit-status">Status</label>
        <select id="commitment-edit-status" value={status} onChange={(event) => setStatus(event.target.value as CommitmentStatus)}>
          <option value="scheduled">Scheduled</option><option value="tentative">Tentative</option>
          <option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No-show</option>
        </select>
        <label className="settings-label" htmlFor="commitment-edit-when">Date and time</label>
        <input id="commitment-edit-when" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
        <label className="settings-label" htmlFor="commitment-edit-duration">Duration (minutes)</label>
        <input id="commitment-edit-duration" type="number" min="1" max="1440" value={duration} onChange={(event) => setDuration(event.target.value)} />
        <label className="settings-label" htmlFor="commitment-edit-job">Related job</label>
        <select id="commitment-edit-job" value={jobId} onChange={(event) => setJobId(event.target.value)}>
          <option value="">No job linked</option>
          {jobs.map((job) => <option key={job.id} value={job.id}>{job.name}</option>)}
        </select>
        <label className="settings-label" htmlFor="commitment-edit-location">Location</label>
        <LocationAutocomplete
          value={location}
          placeholder="Address, venue or call location"
          onChange={(value) => { setLocation(value); setCoords(null); }}
          onPlaceSelected={(place) => {
            setLocation(place.formattedAddress);
            setCoords({ lat: place.lat, lng: place.lng });
          }}
        />
        <label className="settings-label" htmlFor="commitment-edit-join-url">Join link (optional)</label>
        <input id="commitment-edit-join-url" type="url" value={joinUrl} onChange={(event) => setJoinUrl(event.target.value)} placeholder="https://…" />
        <label className="settings-label" htmlFor="commitment-edit-brief-delivery">Brief delivery</label>
        <select id="commitment-edit-brief-delivery" value={briefDelivery} onChange={(event) => setBriefDelivery(event.target.value)}>
          <option value="on_demand">On demand</option>
          <option value="before">30–60 minutes before</option>
          <option value="morning">In the morning</option>
        </select>
        {error ? <p role="alert" style={{ color: 'var(--hazard)', fontSize: 12 }}>{error}</p> : null}
        <div className="capture-row">
          <button type="button" className="btn btn-steel" style={{ flex: 1 }} disabled={saving} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save commitment'}</button>
          <button type="button" className="btn-text ux-button ux-button--quiet" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
