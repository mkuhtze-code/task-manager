'use client';

import { useState } from 'react';
import type { CommitmentKind } from '@/lib/meetingTypes';
import type { NewMeetingPayload } from '@/components/MeetingSheets';
import { combineDateAndTime, parseTimeInput } from '@/lib/meetingUtils';
import { localDateStr } from '@/lib/timeFormat';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { ChevronIcon } from '@/components/icons';
import { MagneticButton, RollingLabel, ShimmerText, StateSwap, celebrateSuccess, useErrorShake } from '@/lib/ui/motion';

const KIND_LABELS: Record<CommitmentKind, string> = {
  appointment: 'Appointment',
  meeting: 'Meeting',
  call: 'Call',
  inspection: 'Inspection',
  event: 'Event',
  booking: 'Booking',
  other: 'Commitment',
};

const KIND_OPTIONS: CommitmentKind[] = ['meeting', 'appointment', 'call', 'inspection', 'booking', 'event', 'other'];

/** Plain, direct meeting form. One save, no day-impact step unless there is a real risk. */
export default function AddMeetingSheet(props: {
  saving: boolean;
  initialDate?: string;
  onClose: () => void;
  onCreate: (payload: NewMeetingPayload) => void;
  onMoreOptions?: () => void;
}) {
  const { saving, initialDate = '', onClose, onCreate, onMoreOptions } = props;
  const dialogRef = useDialogA11y(onClose);
  const today = localDateStr(new Date());
  const [kind, setKind] = useState<CommitmentKind>('meeting');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(initialDate || today);
  const [time, setTime] = useState('');
  const [duration, setDuration] = useState('30');
  const [place, setPlace] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);

  const kindWord = KIND_LABELS[kind].toLowerCase();

  function submit() {
    if (!title.trim()) {
      setError('Add a title');
      return;
    }
    if (!date) {
      setError('Pick a date');
      return;
    }
    const mins = Number(duration);
    if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
      setError('Duration must be between 1 and 1440 minutes.');
      return;
    }
    setError('');
    const clock = time ? parseTimeInput(time) : null;
    const startTime = clock ? combineDateAndTime(date, clock) : null;
    onCreate({
      text: title.trim(),
      kind,
      durationMins: mins,
      startTime,
      plannedDate: startTime ? null : date,
      jobId: null,
      locationText: place.trim() || null,
      lat: null,
      lng: null,
      notes: notes.trim(),
      participants: [],
    });
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="capture-sheet new-meeting-sheet meeting-create-sheet meeting-quick-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-meeting-title"
      >
        <div className="meeting-create-head">
          <div className="meeting-create-head__copy">
            <h2 id="new-meeting-title" className="meeting-create-title">New {kindWord}</h2>
            <p className="meeting-create-helper">Fill in the details and save.</p>
          </div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>

        <div className="meeting-create-body">
          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-kind">Type</label>
            <div className="meeting-create-select">
              <select id="new-meeting-kind" value={kind} onChange={(event) => setKind(event.target.value as CommitmentKind)}>
                {KIND_OPTIONS.map((option) => (
                  <option key={option} value={option}>{KIND_LABELS[option]}</option>
                ))}
              </select>
              <span className="meeting-create-select__chevron" aria-hidden="true"><ChevronIcon size={16} /></span>
            </div>
          </div>

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-title-field">Title</label>
            <input
              id="new-meeting-title-field"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') submit(); }}
              placeholder="e.g. Site visit"
              autoFocus
            />
          </div>

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-date">Date</label>
            <input id="new-meeting-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-time">Time</label>
            <input id="new-meeting-time" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
            <p className="meeting-create-helper">Leave empty for no fixed time.</p>
          </div>

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-duration">Duration</label>
            <input
              id="new-meeting-duration"
              type="number"
              min={1}
              max={1440}
              inputMode="numeric"
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
            />
            <p className="meeting-create-helper">Minutes</p>
          </div>

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-location">Place</label>
            <input
              id="new-meeting-location"
              type="text"
              value={place}
              onChange={(event) => setPlace(event.target.value)}
              placeholder="Address or place"
            />
          </div>

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-notes">Notes</label>
            <textarea
              id="new-meeting-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Anything to remember"
              rows={3}
            />
          </div>
        </div>

        <div className="meeting-create-footer">
          {error ? <p id="new-meeting-error" role="alert" className={`meeting-create-error ${errorShake}`}>{error}</p> : null}
          <div className="meeting-create-actions">
            <MagneticButton type="button" className="meeting-create-primary" data-walkthrough="meeting-add" onClick={submit} disabled={saving}>
              <StateSwap swapKey={saving}>{saving ? <ShimmerText>Saving…</ShimmerText> : <RollingLabel label={`Add ${kindWord}`} />}</StateSwap>
            </MagneticButton>
            <button type="button" className="meeting-create-secondary" onClick={onClose}>Cancel</button>
            {onMoreOptions ? (
              <button type="button" className="meeting-create-secondary" onClick={onMoreOptions}>
                More options
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
