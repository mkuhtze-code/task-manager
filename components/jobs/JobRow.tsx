'use client';

import ObjectRow from '@/components/instrument/ObjectRow';

export type JobRowState = 'active' | 'unstarted' | 'complete';

export type JobRowProps = {
  id: string;
  name: string;
  client?: string | null;
  location?: string | null;
  state: JobRowState;
  /** Short read on the right: "2 today", "3 open" or "Complete". */
  glance: string;
  /** The next piece of work; the row does not carry the whole plan. */
  next?: string | null;
  /** Scheduled day, already formatted for this lens. */
  scheduled?: string | null;
  ariaLabel: string;
};

/**
 * One Job in the shared object-row grammar.
 *
 * The row keeps the register readable at a glance: identity, state and the
 * next action. Progress, evidence, files and the full task plan stay in the
 * Job detail, so the list does not repeat the workspace.
 */
export default function JobRow(p: JobRowProps) {
  const place = [p.client, p.location].filter(Boolean).join(' · ');

  return (
    <ObjectRow
      href={'/jobs/' + p.id}
      objectType="job"
      entityId={p.id}
      state={p.state}
      className="job-row"
      ariaLabel={p.ariaLabel}
      leading={<span className="job-row__marker" aria-hidden="true" />}
      identity={p.name}
      glance={p.glance}
      context={
        <>
          {p.scheduled ? <span className="job-row__when">{p.scheduled} · </span> : null}
          {place || 'Job workspace'}
          {p.next ? <span className="job-row__next">Next · {p.next}</span> : null}
        </>
      }
    />
  );
}
