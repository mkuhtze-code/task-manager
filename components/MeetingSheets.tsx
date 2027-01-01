'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Job } from '@/lib/jobTypes';
import type { CapturedMedia } from '@/lib/meetingCapture';
import type { CommitmentKind } from '@/lib/meetingTypes';
import { parseMins, localDateStr } from '@/lib/timeFormat';
import { parseMeetingInput, combineDateAndTime, meetingPrefillFacets, resolveMeetingSubmitFacets } from '@/lib/meetingUtils';
import type { JobLocationCandidate } from '@/lib/unifiedInput/resolve';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import MicButton from '@/components/MicButton';
import { textForCaptureField } from '@/hooks/useCaptureSpeech';
import { processCaptureSpeech } from '@/lib/speech';
import { AudioNote, PhotoImage } from '@/components/MediaRender';
import { ChevronIcon, CloseIcon, MapPinIcon, TrashIcon } from '@/components/icons';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import InfoTip from '@/components/InfoTip';
import { RollingLabel, ShimmerText } from '@/lib/ui/motion';

export type NewMeetingPayload = {
  text: string;
  kind: CommitmentKind;
  durationMins: number;
  startTime: string | null;
  plannedDate: string | null;
  jobId: string | null;
  locationText: string | null;
  lat: number | null;
  lng: number | null;
  notes: string;
  participants: string[];
};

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

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Show a stored YYYY-MM-DD date as "17 Dec 2026". */
function formatSheetDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return 'No date';
  const month = SHORT_MONTHS[Number(match[2]) - 1];
  if (!month) return 'No date';
  return `${Number(match[3])} ${month} ${match[1]}`;
}

/** Show an input HH:MM time as "2 pm" or "2:30 pm". */
function formatSheetTime(value: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return 'No fixed time';
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 'No fixed time';
  const suffix = hours >= 12 ? 'pm' : 'am';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return minutes === 0 ? `${hour12} ${suffix}` : `${hour12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/** Show a minute count as "30 min" or "1 hr 30 min". */
function formatSheetDuration(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

// Record a meeting the way the user thinks: one thought in, facets out.
// Sits on the SAME deterministic unified-thought parser tasks use — there
// is no meeting-specific parser. "Meeting with Tim at Belgium Rd tomorrow
// at 2pm" fills the title, day, time, location and the job/location
// resolution against real jobs in one pass.
export function NewMeetingSheet(props: {
  saving: boolean;
  jobs: Job[];
  initialText?: string;
  initialNotes?: string;
  initialParticipants?: string[];
  initialDate?: string;
  initialTime?: string;
  initialLocationText?: string;
  initialJobId?: string | null;
  onClose: () => void;
  onCreate: (payload: NewMeetingPayload) => void;
}) {
  const { saving, jobs, initialText = '', initialNotes = '', initialParticipants = [], initialDate = '', initialTime = '', initialLocationText = '', initialJobId = null, onClose, onCreate } = props;
  const dialogRef = useDialogA11y(onClose);
  const today = localDateStr(new Date());

  const [text, setText] = useState(initialText);
  const [kind, setKind] = useState<CommitmentKind>('meeting');
  const kindLabel = KIND_LABELS[kind];
  const kindWord = kindLabel.toLowerCase();
  const [durationInput, setDurationInput] = useState('30m');
  const [dateInput, setDateInput] = useState(initialDate || today);
  const [timeInput, setTimeInput] = useState(initialTime);
  const [notes, setNotes] = useState(initialNotes);
  const [participantsInput, setParticipantsInput] = useState(initialParticipants.join(', '));
  const [locationText, setLocationText] = useState(initialLocationText);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [jobId, setJobId] = useState<string | null>(initialJobId);
  const [showJobField, setShowJobField] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [declinedResolution, setDeclinedResolution] = useState(false);
  const [error, setError] = useState('');

  const preview = useMemo(() => parseMeetingInput(text, jobs, today), [text, jobs, today]);

  const prefilled = useRef({ date: !!initialDate, time: !!initialTime });
  useEffect(() => {
    // Date and clock are independent facets. An explicit date supplied by the
    // caller must not prevent a clock parsed from the meeting title being used.
    const facets = meetingPrefillFacets(preview, prefilled.current.date, prefilled.current.time);
    if (facets.date) {
      prefilled.current.date = true;
      setDateInput(facets.date);
    }
    if (facets.time) {
      prefilled.current.time = true;
      setTimeInput(facets.time);
    }
  }, [preview.date, preview.clock]);

  const resolutionVisible = preview.hadFacets && (preview.resolution.state !== 'none' || preview.date || preview.clock || preview.locationHint);
  const proposal = preview.resolution.state === 'proposed' ? preview.resolution.candidate : null;
  const choices = preview.resolution.state === 'choose' ? preview.resolution.candidates : [];

  function confirmResolution(c: JobLocationCandidate) {
    setJobId(c.jobId);
    setDeclinedResolution(true);
    if (c.matchedField === 'location' && c.locationText) {
      setLocationText(c.locationText);
      setCoords(c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : null);
    }
  }

  function chosenJob() {
    return jobs.find((j) => j.id === jobId) ?? null;
  }

  function submit() {
    const title = text.trim();
    if (title.length === 0) {
      setError('Add a description');
      return;
    }
    if (!dateInput) {
      setError('Pick a date');
      return;
    }
    setError('');
    const mins = parseMins(durationInput) ?? 30;
    const finalFacets = resolveMeetingSubmitFacets(
      preview, dateInput, timeInput, prefilled.current.date, prefilled.current.time,
    );
    const startTime = finalFacets.clock ? combineDateAndTime(finalFacets.date, finalFacets.clock) : null;
    onCreate({
      text: title,
      kind,
      durationMins: mins,
      startTime,
      plannedDate: startTime ? null : finalFacets.date,
      jobId,
      locationText: locationText.trim() || null,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      notes: notes.trim(),
      participants: participantsInput.split(/[;,]/).map((name) => name.trim()).filter(Boolean).slice(0, 30),
    });
  }

  const job = chosenJob();
  const durationMins = parseMins(durationInput) ?? 30;
  const whenSummary = `${dateInput ? formatSheetDate(dateInput) : 'No date'} · ${timeInput ? formatSheetTime(timeInput) : 'No fixed time'} · ${formatSheetDuration(durationMins)}`;
  const hasOptionalActive = Boolean(timeInput || durationInput !== '30m' || locationText.trim() || jobId || showJobField || notes.trim());

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="capture-sheet new-meeting-sheet meeting-create-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-meeting-title"
      >
        <div className="meeting-create-head">
          <div className="meeting-create-head__copy">
            <h2 id="new-meeting-title" className="meeting-create-title">New {kindWord} <InfoTip label="About meeting capture">Describe it in your own words and Dokkit fills in the date, time and place.</InfoTip></h2>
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
            <label className="meeting-create-label" htmlFor="new-meeting-text">Description</label>
            <div className="meeting-create-input-row">
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
                id="new-meeting-text"
                placeholder="e.g. Dentist tomorrow at 2pm"
                autoFocus
              />
              <MicButton
                onResult={(spoken) => {
                  const result = processCaptureSpeech({ text: spoken });
                  const next = textForCaptureField(result);
                  setText((prev) => (prev.trim().length > 0 ? `${prev.trim()} ${next}` : next));
                }}
              />
            </div>
          </div>

          {resolutionVisible && (
            <div className="unified-thought-panel">
              <div className="unified-thought-summary">
                {preview.title && preview.title.length > 0 && (
                  <span className="unified-thought-intent">Title: <strong>{preview.title}</strong></span>
                )}
                <span className="unified-thought-facets">
                  {preview.date && (
                    <span className="unified-thought-chip">
                      <span className="unified-thought-chip__label">Date</span>
                      {formatSheetDate(preview.date)}
                    </span>
                  )}
                  {preview.clock && (
                    <span className="unified-thought-chip">
                      <span className="unified-thought-chip__label">Time</span>
                      {formatSheetTime(`${preview.clock.hour}:${String(preview.clock.minute).padStart(2, '0')}`)}
                    </span>
                  )}
                  {preview.locationHint && (
                    <span className="unified-thought-chip">
                      <span className="unified-thought-chip__label">Place</span>
                      {preview.locationHint}
                    </span>
                  )}
                </span>
              </div>

              {!declinedResolution && proposal && (
                <div className="unified-thought-confirm">
                  <span className="unified-thought-prompt">
                    Do you mean{' '}
                    <strong>
                      {proposal.matchedField === 'location' && proposal.locationText
                        ? proposal.locationText
                        : proposal.jobName}
                    </strong>
                    {proposal.matchedField === 'location' ? ` (${proposal.jobName})` : ''}?
                  </span>
                  <div className="unified-thought-actions">
                    <button type="button" className="meeting-create-primary" onClick={() => confirmResolution(proposal)}>
                      Yes
                    </button>
                    <button type="button" className="meeting-create-secondary" onClick={() => setDeclinedResolution(true)}>
                      Not this
                    </button>
                  </div>
                </div>
              )}

              {!declinedResolution && choices.length > 0 && (
                <div className="unified-thought-choose">
                  <span className="unified-thought-prompt">Which one?</span>
                  <div className="sheet-inline-options">
                    {choices.map((c) => (
                      <button
                        type="button"
                        key={c.jobId}
                        className="move-day-option"
                        onClick={() => confirmResolution(c)}
                      >
                        {c.matchedField === 'location' && c.locationText ? `${c.locationText} (${c.jobName})` : c.jobName}
                      </button>
                    ))}
                    <button type="button" className="meeting-create-secondary" onClick={() => setDeclinedResolution(true)}>
                      Not here
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="meeting-create-field">
            <label className="meeting-create-label" htmlFor="new-meeting-participants">Attendees</label>
            <input
              id="new-meeting-participants"
              type="text"
              value={participantsInput}
              onChange={(event) => setParticipantsInput(event.target.value)}
              placeholder="Names or emails"
            />
          </div>

          <div className="meeting-create-field">
            <span className="meeting-create-label" id="new-meeting-when-label">When</span>
            <div className="meeting-create-when" role="group" aria-labelledby="new-meeting-when-label">
              <span className="meeting-create-when__value">{whenSummary}</span>
              {job ? (
                <span className="meeting-create-when__job">Job: <strong>{job.name}</strong></span>
              ) : null}
            </div>
          </div>

          <div className="meeting-create-field">
            <span className="meeting-create-label" id="new-meeting-more-label">More details (optional)</span>
            <button
              type="button"
              className="meeting-create-disclosure"
              aria-expanded={moreOpen}
              aria-controls="new-meeting-more"
              aria-labelledby="new-meeting-more-label new-meeting-more-toggle"
              onClick={() => setMoreOpen((v) => !v)}
            >
              <span id="new-meeting-more-toggle">
                {moreOpen ? 'Hide details' : hasOptionalActive ? 'Edit time, place, job and notes' : 'Time, place, job and notes'}
              </span>
              <span className="meeting-create-disclosure__chevron" aria-hidden="true"><ChevronIcon size={16} /></span>
            </button>
          </div>

          {moreOpen ? (
            <div id="new-meeting-more" className="meeting-create-more">
              <div className="meeting-create-field">
                <label className="meeting-create-label" htmlFor="new-meeting-date">Date</label>
                <input
                  id="new-meeting-date"
                  type="date"
                  value={dateInput}
                  onChange={(e) => { setDateInput(e.target.value); prefilled.current.date = true; }}
                />
              </div>

              <div className="meeting-create-field">
                <label className="meeting-create-label" htmlFor="new-meeting-time">Time (optional)</label>
                <input
                  id="new-meeting-time"
                  type="time"
                  value={timeInput}
                  onChange={(e) => { setTimeInput(e.target.value); prefilled.current.time = true; }}
                />
              </div>

              <div className="meeting-create-field">
                <label className="meeting-create-label" htmlFor="new-meeting-duration">Duration</label>
                <input
                  id="new-meeting-duration"
                  type="text"
                  value={durationInput}
                  onChange={(e) => setDurationInput(e.target.value)}
                  placeholder="30m"
                />
              </div>

              <div className="meeting-create-field">
                <label className="meeting-create-label" htmlFor="new-meeting-location">Where (optional)</label>
                <LocationAutocomplete
                  id="new-meeting-location"
                  aria-label="Where (optional)"
                  value={locationText}
                  placeholder="Search for a place or address"
                  onChange={(t) => setLocationText(t)}
                  onPlaceSelected={(r) => {
                    setLocationText(r.formattedAddress);
                    setCoords({ lat: r.lat, lng: r.lng });
                  }}
                />
              </div>

              <div className="meeting-create-field">
                <span className="meeting-create-label">Job (optional)</span>
                {job ? (
                  <div className="meeting-create-job">
                    <span className="meeting-create-job__name">{job.name}</span>
                    <button
                      type="button"
                      className="meeting-create-secondary meeting-create-secondary--compact"
                      onClick={() => { setJobId(null); setShowJobField(false); }}
                    >
                      Clear
                    </button>
                  </div>
                ) : !showJobField ? (
                  <button type="button" className="meeting-create-disclosure" aria-expanded={false} onClick={() => setShowJobField(true)}>
                    <span>Choose a job</span>
                    <span className="meeting-create-disclosure__chevron" aria-hidden="true"><ChevronIcon size={16} /></span>
                  </button>
                ) : jobs.length === 0 ? (
                  <div className="meeting-create-job-empty">
                    <span>No jobs yet. Add one from the Jobs tab.</span>
                    <button
                      type="button"
                      className="meeting-create-secondary meeting-create-secondary--compact"
                      onClick={() => setShowJobField(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="meeting-create-job-list">
                    {jobs.map((j) => (
                      <button
                        type="button"
                        key={j.id}
                        className="move-day-option"
                        onClick={() => { setJobId(j.id); setShowJobField(false); }}
                      >
                        {j.name}
                      </button>
                    ))}
                    <button type="button" className="meeting-create-secondary" onClick={() => setShowJobField(false)}>Cancel</button>
                  </div>
                )}
              </div>

              <div className="meeting-create-field">
                <label className="meeting-create-label" htmlFor="new-meeting-notes">Notes (optional)</label>
                <textarea
                  id="new-meeting-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Anything to remember"
                  rows={3}
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className="meeting-create-footer">
          {error && (
            <p id="new-meeting-error" role="alert" className="meeting-create-error">{error}</p>
          )}
          <div className="meeting-create-actions">
            <button type="button" className="meeting-create-primary" data-walkthrough="meeting-add" onClick={submit} disabled={saving}>
              {saving ? <ShimmerText>Saving…</ShimmerText> : <RollingLabel label={`Add ${kindWord}`} />}
            </button>
            <button type="button" className="meeting-create-secondary" onClick={onClose}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type { CapturedMedia };

// Discussion note capture: one continuous surface for what was said and seen.
// Speaker chips (Customer / Us / Note) are soft attribution for the
// Communication Engine — stored as a quiet text prefix, no schema change.
export type CaptureSpeaker = 'customer' | 'us' | 'note';

export type ObservationCaptureDraft = {
  text: string;
  media: CapturedMedia[];
  speaker?: CaptureSpeaker;
};

export function ObservationCapture(props: {
  saving: boolean;
  text: string;
  media: CapturedMedia[];
  recording: boolean;
  captureError: string | null;
  onTextChange: (text: string) => void;
  onAddPhoto: () => void;
  onToggleVoice: () => void;
  voiceSourceLabel?: string;
  onChangeVoiceSource?: () => void;
  voiceSourceNotice?: string | null;
  onRemoveMedia: (index: number) => void;
  onSave: (draft: ObservationCaptureDraft) => void;
  onCancel: () => void;
  defaultSpeaker?: CaptureSpeaker;
}) {
  const {
    saving,
    text,
    media,
    recording,
    captureError,
    onTextChange,
    onAddPhoto,
    onToggleVoice,
    voiceSourceLabel,
    onChangeVoiceSource,
    voiceSourceNotice,
    onRemoveMedia,
    onSave,
    onCancel,
    defaultSpeaker = 'customer',
  } = props;

  const [speaker, setSpeaker] = useState<CaptureSpeaker>(defaultSpeaker);
  const textRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(Math.max(el.scrollHeight, 72), 240);
    el.style.height = `${next}px`;
  }, [text]);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const t = window.setTimeout(() => {
      try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    }, 40);
    return () => window.clearTimeout(t);
  }, []);

  const canSave = !saving && !recording && (text.trim().length > 0 || media.length > 0);

  function submit() {
    if (!canSave) return;
    onSave({ text, media, speaker });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  }

  const placeholder =
    speaker === 'customer'
      ? 'What did the customer say or want?'
      : speaker === 'us'
        ? 'What did you say, commit to, or need to check?'
        : 'What did you see, hear, or notice?';

  return (
    <div className="observation-capture" role="region" aria-label="Capture meeting note">
      <div className="observation-capture-speaker" role="group" aria-label="Who said this">
        {(
          [
            { id: 'customer' as const, label: 'Customer' },
            { id: 'us' as const, label: 'Us' },
            { id: 'note' as const, label: 'Note' },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={
              speaker === opt.id
                ? 'meeting-pill meeting-pill--primary observation-speaker-chip'
                : 'meeting-pill observation-speaker-chip'
            }
            aria-pressed={speaker === opt.id}
            disabled={saving}
            onClick={() => setSpeaker(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <textarea
        ref={textRef}
        data-walkthrough="meeting-log-input"
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        rows={3}
        className="observation-capture-text"
        aria-label="Meeting note"
        enterKeyHint="done"
      />

      <div className="observation-capture-toolbar">
        <div className="observation-capture-tools">
          <button type="button" className="meeting-pill" onClick={onAddPhoto} disabled={saving}>+ Photo</button>
          <button
            type="button"
            className={recording ? 'meeting-pill meeting-pill--primary' : 'meeting-pill'}
            onClick={onToggleVoice}
            disabled={saving}
            aria-pressed={recording}
          >
            {recording ? 'Stop recording' : '+ Voice'}
          </button>
        </div>
        <p className="observation-capture-hint">
          {recording ? 'Recording… tap Stop when finished' : '⌘/Ctrl+Enter to save'}
        </p>
        {voiceSourceLabel && onChangeVoiceSource ? (
          <p className="voice-source-line">
            <span>
              Voice source: <strong>{voiceSourceLabel}</strong>
            </span>
            <button
              type="button"
              className="voice-source-change"
              onClick={onChangeVoiceSource}
              disabled={saving}
            >
              Change
            </button>
          </p>
        ) : null}
        {voiceSourceNotice ? (
          <p className="voice-source-notice" role="status">
            {voiceSourceNotice}
          </p>
        ) : null}
      </div>

      {captureError && (
        <p className="meeting-capture-error" role="alert" id="meeting-capture-error">{captureError}</p>
      )}

      {media.length > 0 && (
        <div className="pending-media" aria-label="Attached media">
          {media.map((m, i) => (
            <div key={m.uri} className="pending-media-item">
              {m.mediaType === 'audio' ? <AudioNote uri={m.uri} /> : <PhotoImage uri={m.uri} alt="Captured photo" />}
              <button type="button" aria-label="Remove" className="pending-media-remove" onClick={() => onRemoveMedia(i)}>
                <CloseIcon size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="observation-capture-footer">
        <button type="button" className="meeting-pill meeting-pill--primary" onClick={submit} disabled={!canSave}>
          {saving ? <ShimmerText>Saving…</ShimmerText> : <RollingLabel label="Save" />}
        </button>
        <button type="button" className="meeting-pill" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </div>
  );
}
