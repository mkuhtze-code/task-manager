'use client';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Job } from '@/lib/jobTypes';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import { TrashIcon } from '@/components/icons';
import { HoldToConfirm, MagneticButton, RollingLabel, ShimmerText, StateSwap, celebrateSuccess, useErrorShake } from '@/lib/ui/motion';
import { supabase } from '@/lib/supabaseClient';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { requestConfirm } from '@/lib/ui/confirm';
import {
  dayIndexOnTrip,
  daysBetweenInclusive,
  localDateStr,
  type ActiveTripSummary,
} from '@/lib/travelContext';

// New Job / Edit Job — a Job is name + optional client/location.
// Everything else on the detail card is derived context (tasks, meetings, travel).

type JobForm = {
  name: string;
  client: string;
  locationText: string;
  scheduledDate: string;
  coords: { lat: number; lng: number } | null;
};

export type JobDetailContext = {
  openTasks: number;
  doneTasks: number;
  meetings: number;
  nextMeetingLabel?: string | null;
  userId?: string | null;
};

function useJobForm(job: Job | null): {
  form: JobForm;
  setForm: React.Dispatch<React.SetStateAction<JobForm>>;
} {
  const [form, setForm] = useState<JobForm>({
    name: job?.name || '',
    client: job?.client || '',
    locationText: job?.location_text || '',
    scheduledDate: job?.scheduled_date || '',
    coords: job?.lat != null && job?.lng != null ? { lat: job.lat, lng: job.lng } : null,
  });

  useEffect(() => {
    setForm({
      name: job?.name || '',
      client: job?.client || '',
      locationText: job?.location_text || '',
      scheduledDate: job?.scheduled_date || '',
      coords: job?.lat != null && job?.lng != null ? { lat: job.lat, lng: job.lng } : null,
    });
  }, [job?.id]);

  return { form, setForm };
}

export function NewJobSheet(props: {
  saving: boolean;
  initialName?: string;
  initialClient?: string;
  initialLocationText?: string;
  initialScheduledDate?: string;
  onClose: () => void;
  onCreate: (
    name: string,
    client: string,
    locationText: string,
    lat: number | null,
    lng: number | null,
    scheduledDate: string | null
  ) => void;
}) {
  const { saving, initialName = '', initialClient = '', initialLocationText = '', initialScheduledDate = '', onClose, onCreate } = props;
  const dialogRef = useDialogA11y(onClose);
  const { form, setForm } = useJobForm(null);
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);
  useEffect(() => {
    setForm((current) => ({
      ...current,
      name: initialName,
      client: initialClient,
      locationText: initialLocationText,
      scheduledDate: initialScheduledDate,
    }));
  }, [initialName, initialClient, initialLocationText, initialScheduledDate, setForm]);

  function submit() {
    const trimmed = form.name.trim();
    if (trimmed.length === 0) {
      setError('Give the job a name');
      return;
    }
    setError('');
    onCreate(
      trimmed,
      form.client.trim(),
      form.locationText.trim(),
      form.coords?.lat ?? null,
      form.coords?.lng ?? null,
      form.scheduledDate || null
    );
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={dialogRef} className="capture-sheet new-job-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="New job">
        <div className="task-detail-header ins-detail-sheet-header" style={{ marginBottom: 0 }}>
          <div className="settings-panel-title">New job</div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>

        <p className="job-detail-kicker">Job</p>
        <p style={{ fontSize: 12, color: 'var(--ink-soft)', margin: '0 0 10px', lineHeight: 1.4 }}>
          A container for the work — tasks and evidence come next.
        </p>

        <label htmlFor="new-job-name" className="settings-label">
          Job name
        </label>
        <input
          id="new-job-name"
          type="text"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="e.g. Angela Street remodel"
          autoFocus
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'new-job-error' : undefined}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="new-job-client" className="settings-label">Client</label>
          <input
            id="new-job-client"
            type="text"
            value={form.client}
            onChange={(e) => setForm((f) => ({ ...f, client: e.target.value }))}
            placeholder="Optional"
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="new-job-date" className="settings-label">Scheduled date (optional)</label>
          <input id="new-job-date" type="date" value={form.scheduledDate} onChange={(e) => setForm((f) => ({ ...f, scheduledDate: e.target.value }))} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label className="settings-label" htmlFor="new-job-location">Site / location</label>
          <LocationAutocomplete
            id="new-job-location"
            aria-label="Site / location"
            value={form.locationText}
            placeholder="Where is the work? (optional)"
            onChange={(text) => setForm((f) => ({ ...f, locationText: text }))}
            onPlaceSelected={(result) => {
              setForm((f) => ({
                ...f,
                locationText: result.formattedAddress,
                coords: { lat: result.lat, lng: result.lng },
              }));
            }}
          />
        </div>

        <div className="stop-context-strip" style={{ marginTop: 4 }}>
          <div className="stop-context-line">
            <span className="stop-context-kicker">Next</span>
            <span>Add tasks on the job — or link it as a work stop on a trip</span>
          </div>
        </div>

        {error && (
          <p id="new-job-error" role="alert" className={errorShake} style={{ color: 'var(--hazard)', fontSize: 12, margin: 0 }}>
            {error}
          </p>
        )}
        <MagneticButton type="button" className="btn btn-steel" data-walkthrough="job-create" onClick={submit} disabled={saving}>
          <StateSwap swapKey={saving}>{saving ? <ShimmerText>Creating…</ShimmerText> : 'Create job'}</StateSwap>
        </MagneticButton>
      </div>
    </div>
  );
}

/**
 * Job details card — identity you edit; progress & connections Dokkit surfaces.
 * Mobile-first sheet; desktop already centers sheets as cards.
 */
export function JobEditSheet(props: {
  job: Job;
  saving: boolean;
  context?: JobDetailContext;
  onClose: () => void;
  onSave: (
    name: string,
    client: string,
    locationText: string,
    lat: number | null,
    lng: number | null,
    scheduledDate: string | null
  ) => Promise<boolean> | boolean;
  onDelete: () => void;
}) {
  const { job, saving, context, onClose, onSave, onDelete } = props;
  const dialogRef = useDialogA11y(onClose);
  const { form, setForm } = useJobForm(job);
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);
  const [pending, setPending] = useState(false);
  const pendingSaveRef = useRef<Promise<boolean> | null>(null);
  const [trip, setTrip] = useState<ActiveTripSummary | null>(null);
  const [tripDayIndex, setTripDayIndex] = useState(0);
  const [tripTotalDays, setTripTotalDays] = useState(0);

  useEffect(() => {
    const uid = context?.userId;
    if (!uid) {
      setTrip(null);
      return;
    }
    const todayStr = localDateStr();
    void (async () => {
      const { data } = await supabase
        .from('trips')
        .select('id, name, start_date, end_date')
        .eq('user_id', uid)
        .lte('start_date', todayStr)
        .gte('end_date', todayStr)
        .order('start_date', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!data) {
        setTrip(null);
        return;
      }
      const t = data as ActiveTripSummary;
      setTrip(t);
      setTripDayIndex(dayIndexOnTrip(t.start_date, todayStr));
      setTripTotalDays(daysBetweenInclusive(t.start_date, t.end_date));
    })();
  }, [context?.userId]);

  function resetToSaved() {
    setForm({
      name: job.name || '',
      client: job.client || '',
      locationText: job.location_text || '',
      scheduledDate: job.scheduled_date || '',
      coords: job.lat != null && job.lng != null ? { lat: job.lat, lng: job.lng } : null,
    });
  }

  function commit(): Promise<boolean> {
    if (pendingSaveRef.current) return pendingSaveRef.current;
    const trimmed = form.name.trim();
    if (trimmed.length === 0) {
      setError('Give the job a name');
      return Promise.resolve(false);
    }
    setError('');
    setPending(true);
    const request = (async () => {
      try {
        const saved = await onSave(
          trimmed,
          form.client.trim(),
          form.locationText.trim(),
          form.coords?.lat ?? null,
          form.coords?.lng ?? null,
          form.scheduledDate || null
        );
        if (saved === false) {
          setError('Could not save the job. No changes were saved.');
          resetToSaved();
          return false;
        }
        celebrateSuccess(null, { burst: false });
        return true;
      } catch (err) {
        console.error('Could not save the job:', err);
        setError('Could not save the job. No changes were saved.');
        resetToSaved();
        return false;
      } finally {
        setPending(false);
      }
    })().finally(() => {
      pendingSaveRef.current = null;
    });
    pendingSaveRef.current = request;
    return request;
  }

  async function saveAndClose() {
    if (await commit()) onClose();
  }

  const openTasks = context?.openTasks ?? 0;
  const doneTasks = context?.doneTasks ?? 0;
  const totalTasks = openTasks + doneTasks;
  const meetings = context?.meetings ?? 0;
  const progressPct =
    totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : null;
  const busy = saving || pending;

  return (
    <div
      className="sheet-backdrop"
      onClick={() => {
        void saveAndClose();
      }}
    >
      <div
        ref={dialogRef}
        className="sheet-panel act-sheet capture-sheet task-detail-sheet job-detail-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Job"
      >
        <div className="task-detail-header ins-detail-sheet-header" style={{ justifyContent: 'flex-end' }}>
          <SheetDismiss onDismiss={() => { void saveAndClose(); }} label="Close" />
        </div>

        <p className="job-detail-kicker">Job</p>

        <label htmlFor="edit-job-name" className="settings-label">
          Job name
        </label>
        <input
          id="edit-job-name"
          type="text"
          className="task-detail-name"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          onBlur={() => { void commit(); }}
          placeholder="Job name"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'edit-job-error' : undefined}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="edit-job-client" className="settings-label">Client</label>
          <input
            id="edit-job-client"
            type="text"
            value={form.client}
            onChange={(e) => setForm((f) => ({ ...f, client: e.target.value }))}
            onBlur={() => { void commit(); }}
            placeholder="Optional"
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="edit-job-date" className="settings-label">Scheduled date (optional)</label>
          <input id="edit-job-date" type="date" value={form.scheduledDate} onChange={(e) => setForm((f) => ({ ...f, scheduledDate: e.target.value }))} onBlur={() => { void commit(); }} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label className="settings-label" htmlFor="edit-job-location">Site / location</label>
          <LocationAutocomplete
            id="edit-job-location"
            aria-label="Site / location"
            value={form.locationText}
            placeholder="Where is the work?"
            onChange={(text) => setForm((f) => ({ ...f, locationText: text }))}
            onPlaceSelected={(result) => {
              setForm((f) => ({
                ...f,
                locationText: result.formattedAddress,
                coords: { lat: result.lat, lng: result.lng },
              }));
              onSave(
                form.name.trim(),
                form.client.trim(),
                result.formattedAddress,
                result.lat,
                result.lng,
                form.scheduledDate || null
              );
            }}
          />
          <p style={{ fontSize: 11, color: 'var(--ink-faint)', margin: 0 }}>
            {form.coords
              ? 'Mapped — useful for travel and site days'
              : 'Not mapped yet — pick a place suggestion'}
          </p>
        </div>

        <div className="stop-context-strip job-context-strip">
          <div className="stop-context-line">
            <span className="stop-context-kicker">Work</span>
            <span>
              {totalTasks === 0
                ? 'No tasks yet'
                : `${openTasks} open · ${doneTasks} done`}
              {progressPct != null ? ` · ${progressPct}%` : ''}
            </span>
          </div>
          {meetings > 0 && (
            <div className="stop-context-line">
              <span className="stop-context-kicker">Meetings</span>
              <span>
                {meetings} linked
                {context?.nextMeetingLabel ? ` · ${context.nextMeetingLabel}` : ''}
              </span>
            </div>
          )}
          {trip && (
            <div className="stop-context-line">
              <span className="stop-context-kicker">Travel</span>
              <span>
                On {trip.name} · Day {tripDayIndex} of {tripTotalDays}
              </span>
            </div>
          )}
          {!trip && meetings === 0 && totalTasks === 0 && (
            <div className="stop-context-line">
              <span className="stop-context-kicker">Hint</span>
              <span>Add tasks, link meetings, or plan a site trip from Travel</span>
            </div>
          )}
        </div>

        <div className="job-detail-links">
          {meetings > 0 && (
            <Link
              href="/meetings"
              className="meeting-pill"
              style={{ minHeight: 44 }}
              onClick={(e) => e.stopPropagation()}
            >
              Meetings
            </Link>
          )}
          {trip && (
            <Link
              href={`/travel/${trip.id}`}
              className="meeting-pill"
              style={{ minHeight: 44 }}
              onClick={(e) => e.stopPropagation()}
            >
              Open trip →
            </Link>
          )}
        </div>

        {error && (
          <p id="edit-job-error" role="alert" className={errorShake} style={{ color: 'var(--hazard)', fontSize: 12, margin: 0 }}>
            {error}
          </p>
        )}

        <MagneticButton type="button" className="btn btn-steel" onClick={() => { void saveAndClose(); }} disabled={busy}>
          <StateSwap swapKey={busy}>{busy ? <ShimmerText>Saving…</ShimmerText> : <RollingLabel label="Save" />}</StateSwap>
        </MagneticButton>

        <div className="detail-delete">
          <HoldToConfirm
            className="btn btn-danger"
            hint="Hold to delete"
            onClickFallback={() => {
              void requestConfirm({ message: `Delete "${job.name}"? Its tasks stay — they're just not in a job anymore.`, title: 'Delete job', confirmLabel: 'Delete job', cancelLabel: 'Keep job' }).then((ok) => { if (ok) onDelete(); });
            }}
            onConfirm={() => onDelete()}
          >
            <TrashIcon /> Delete job
          </HoldToConfirm>
        </div>
      </div>
    </div>
  );
}
