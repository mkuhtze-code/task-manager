'use client';

import { useDialogA11y } from '@/hooks/useDialogA11y';

type ReviewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | {
      kind: 'preview';
      result: {
        impacts: Array<{
          transitionId: string;
          changeType?: 'removed';
          after: { from: { id: string }; to: { id: string }; status: string; slackMins: number | null };
        }>;
        sequence: Array<{ id: string; title: string }>;
        baselineStatusCounts: Record<string, number>;
        projectedStatusCounts: Record<string, number>;
        overlaps?: Array<{ idA: string; titleA: string; idB: string; titleB: string; overlapMins: number }>;
        dateOnlyChanges?: Array<{
          jobId: string;
          title: string;
          fromDate: string | null;
          toDate: string | null;
          note?: string;
          sourceDayJobs?: Array<{ id: string; name: string }>;
          destinationDayJobs?: Array<{ id: string; name: string }>;
          nextWorkChanges?: Array<{
            date: string;
            role: 'source' | 'destination';
            before: { taskId: string; title: string; windowLabel: string; why: string[]; unknownEstimate: boolean; unknownTravel: boolean } | null;
            after: { taskId: string; title: string; windowLabel: string; why: string[]; unknownEstimate: boolean; unknownTravel: boolean } | null;
          }>;
        }>;
      };
    };

const labels: Record<string, string> = {
  clear: 'Clear', tight: 'Tight arrival', conflict: 'Conflict', unverifiable: 'Route or timing unknown',
};

type NextWorkSnapshot = { taskId: string; title: string; windowLabel: string; why: string[]; unknownEstimate: boolean; unknownTravel: boolean };

function nextWorkText(snapshot: NextWorkSnapshot | null): string {
  if (!snapshot) return 'No open task on this date.';
  return [snapshot.title, snapshot.windowLabel, ...snapshot.why].filter(Boolean).join(' · ');
}

export default function TransitionImpactReviewDialog(props: {
  state: ReviewState;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { state, onConfirm, onCancel } = props;
  const dialogRef = useDialogA11y(onCancel);
  const title = state.kind === 'loading' ? 'Checking day impact' :
    state.kind === 'error' ? 'Impact check unavailable' : 'Review the day impact';
  const sequenceTitles = state.kind === 'preview'
    ? new Map(state.result.sequence.map((item) => [item.id, item.title]))
    : new Map<string, string>();

  return (
    <div role="presentation" onClick={state.kind === 'loading' ? undefined : onCancel}
      style={{ position: 'fixed', inset: 0, zIndex: 10050, background: 'rgba(10,18,24,.58)', display: 'grid', placeItems: 'center', padding: 20 }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="transition-impact-title"
        onClick={(event) => event.stopPropagation()}
        style={{ position: 'relative', width: 'min(560px, 100%)', maxHeight: 'min(82vh, 760px)', overflow: 'auto', background: 'var(--surface, #f1efe6)', color: 'var(--ink, #1a2933)', border: '1px solid rgba(26,41,51,.18)', borderRadius: 14, padding: 22, boxShadow: '0 24px 80px rgba(0,0,0,.28)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ fontSize: 11, letterSpacing: '.12em', textTransform: 'uppercase', opacity: .65, marginBottom: 8 }}>Dokkit · review before save</div>
          <button type="button" className="ins-nav-dismiss" aria-label="Close" onClick={onCancel} data-autofocus style={{ width: 44, height: 44, minWidth: 44, minHeight: 44, border: '1px solid var(--line, #d5d9d8)', borderRadius: 10, background: 'var(--paper, #fff)', color: 'var(--ink, #1a2933)', fontSize: 20 }}>×</button>
        </div>
        <h2 id="transition-impact-title" style={{ margin: '0 0 12px', fontSize: 22, fontWeight: 650 }}>{title}</h2>
        {state.kind === 'loading' ? (
          <p style={{ margin: 0 }}>Assessing the proposed change against the current day. Nothing has been saved.</p>
        ) : state.kind === 'error' ? (
          <>
            <p style={{ margin: '0 0 18px' }}>{state.message}</p>
            <button type="button" className="btn btn-ghost" style={{ minHeight: 44 }} onClick={onCancel}>Return to editing</button>
          </>
        ) : (
          <>
            <p style={{ margin: '0 0 14px' }}>{state.result.dateOnlyChanges?.length ? 'Review the date-only Job anchor change. No appointment time or clock window is being created.' : `This change affects ${state.result.impacts.length} transition${state.result.impacts.length === 1 ? '' : 's'} in the day sequence.`}</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 8, marginBottom: 18 }}>
              {['clear','tight','conflict','unverifiable'].map((key) => (
                <div key={key} style={{ border: '1px solid rgba(26,41,51,.16)', borderRadius: 8, padding: 9 }}>
                  <div style={{ fontSize: 10, opacity: .65 }}>{labels[key]}</div>
                  <div style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{state.result.baselineStatusCounts[key] ?? 0} → {state.result.projectedStatusCounts[key] ?? 0}</div>
                </div>
              ))}
            </div>
            {state.result.dateOnlyChanges?.map((change) => (
              <div key={change.jobId} style={{ border: '1px solid rgba(26,41,51,.16)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 650 }}>{change.title} · date-only Job</div>
                <div style={{ fontSize: 12, opacity: .78, marginTop: 4 }}>{change.fromDate || 'Unscheduled'} → {change.toDate || 'Unscheduled'}</div>
                <div style={{ fontSize: 12, opacity: .7, marginTop: 4 }}>{change.note || 'The Job remains date-only and is not assigned a time.'}</div>
                {change.sourceDayJobs?.length ? <div style={{ fontSize: 12, opacity: .7, marginTop: 6 }}>Other Jobs on source date: {change.sourceDayJobs.map((job) => job.name).join(', ')}</div> : null}
                {change.destinationDayJobs?.length ? <div style={{ fontSize: 12, opacity: .7, marginTop: 4 }}>Other Jobs on destination date: {change.destinationDayJobs.map((job) => job.name).join(', ')}</div> : null}
                {change.nextWorkChanges?.length ? (
                  <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid rgba(26,41,51,.12)' }} data-testid="job-preview-next-work">
                    <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', opacity: .65, marginBottom: 6 }}>Next work · before → after</div>
                    {change.nextWorkChanges.map((day) => (
                      <div key={`${day.role}:${day.date}`} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 650 }}>{day.role === 'source' ? 'Source day' : 'Destination day'} · {day.date}</div>
                        <div style={{ fontSize: 12, opacity: .8, marginTop: 2 }}>Before: {nextWorkText(day.before)}</div>
                        <div style={{ fontSize: 12, opacity: .8, marginTop: 2 }}>After: {nextWorkText(day.after)}</div>
                      </div>
                    ))}
                    <div style={{ fontSize: 11, opacity: .65 }}>Only the Job date moves. Open tasks stay on their dates.</div>
                  </div>
                ) : null}
              </div>
            ))}
            {state.result.overlaps?.length ? (
              <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
                {state.result.overlaps.map((overlap) => (
                  <div key={`${overlap.idA}:${overlap.idB}`} style={{ border: '1px solid rgba(176,32,32,.35)', borderRadius: 8, padding: 10, fontSize: 13 }}>
                    <strong>Conflict:</strong> {overlap.titleA} overlaps {overlap.titleB} by {overlap.overlapMins} min
                  </div>
                ))}
              </div>
            ) : null}
            <div style={{ display: 'grid', gap: 8 }}>
              {state.result.impacts.map((impact) => {
                const from = impact.after.from.id === 'day-base' ? 'Day start' : sequenceTitles.get(impact.after.from.id) || 'Previous commitment';
                const to = sequenceTitles.get(impact.after.to.id) || 'Next commitment';
                const slack = impact.after.slackMins === null ? 'Timing margin unknown' :
                  impact.after.slackMins < 0 ? Math.abs(impact.after.slackMins) + ' min short' : impact.after.slackMins + ' min margin';
                return (
                  <div key={impact.transitionId} style={{ borderTop: '1px solid rgba(26,41,51,.16)', paddingTop: 10 }}>
                    <div style={{ fontSize: 13, fontWeight: 650 }}>{impact.changeType === 'removed' ? 'A transition was removed from the source day' : `${from} → ${to}`}</div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12, opacity: .78, marginTop: 3 }}>
                      <span>{labels[impact.after.status] || impact.after.status}</span>
                      <span>{slack}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button type="button" className="btn btn-ghost" style={{ minHeight: 44 }} onClick={onCancel}>Keep editing</button>
              <button type="button" className="btn btn-steel" style={{ minHeight: 44 }} onClick={onConfirm}>Continue and save</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
