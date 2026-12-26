'use client';

import { useEffect, useRef, useState } from 'react';
import ObjectRow from '@/components/instrument/ObjectRow';
import QuickActions from '@/components/QuickActions';
import TeamActionSheet from '@/components/teams/TeamActionSheet';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import { LONG_PRESS_MS } from '@/lib/gestures/swipe';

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
  const [quickOpen, setQuickOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const { managedTeams } = useTeamsNav();
  const canGiveTeamWork = managedTeams.length > 0;
  const holdTimerRef = useRef<number | null>(null);
  const gestureRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null);
  const suppressClickRef = useRef(false);
  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };
  useEffect(() => clearHold, []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    clearHold();
    gestureRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      gestureRef.current = null;
      suppressClickRef.current = true;
      setQuickOpen(true);
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 600);
      holdTimerRef.current = null;
    }, LONG_PRESS_MS);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 10) {
      clearHold();
      gestureRef.current = null;
    }
  };
  const onPointerEnd = () => {
    clearHold();
    gestureRef.current = null;
  };

  return (
    <div
      className="job-row-gesture"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onContextMenu={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (!suppressClickRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressClickRef.current = false;
      }}
    >
      <ObjectRow
        href={'/jobs/' + p.id}
        objectType="job"
        entityId={p.id}
        state={p.state}
        className="job-row"
        walkthrough="job-row"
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
      {quickOpen && typeof document !== 'undefined' ? (
        <QuickActions
          title={p.name}
          eyebrow="JOB QUICK ACTIONS"
          actions={[
            {
              label: 'Open job',
              href: '/jobs/' + p.id,
              primary: true,
              testId: 'quick-action-open-job',
            },
            ...(canGiveTeamWork
              ? [
                  {
                    label: 'Give job to a teammate',
                    testId: 'quick-action-team',
                    onSelect: () => {
                      setQuickOpen(false);
                      setTeamOpen(true);
                    },
                  },
                ]
              : []),
          ]}
          onClose={() => setQuickOpen(false)}
        />
      ) : null}
      {teamOpen && typeof document !== 'undefined' ? (
        <TeamActionSheet
          item={{ kind: 'job', id: p.id, title: p.name }}
          onClose={() => setTeamOpen(false)}
        />
      ) : null}
    </div>
  );
}
