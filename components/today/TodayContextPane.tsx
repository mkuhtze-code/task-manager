'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import type { NextWorkProjection } from '@/lib/nextTaskRules';
import { commitmentKindLabel } from '@/lib/commitments/project';
import { fmtClock, fmtMins } from '@/lib/timeFormat';

type TodayContextPaneProps = {
  rows: TodayTaskRowModel[];
  commitments?: DayObjectCommitment[];
  nextWork?: NextWorkProjection | null;
  selectedTaskId?: string | null;
  onOpenDetails: (taskId: string) => void;
  isLoading?: boolean;
};

function commitmentTime(item: DayObjectCommitment): string {
  if (item.all_day) return 'All day';
  if (item.timeLabel) return item.timeLabel;
  const date = new Date(item.start_at);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function rowMeta(row: TodayTaskRowModel): string {
  const parts: string[] = [];
  if (row.task.status === 'active') parts.push('Running now');
  if (row.task.intended_time) {
    const clock = fmtClock(row.task.intended_time);
    if (clock) parts.push(clock);
  }
  if (row.remainingForThis > 0) parts.push(fmtMins(row.remainingForThis));
  else if (row.task.estimate_mins > 0) parts.push(fmtMins(row.task.estimate_mins));
  const context = row.jobLabel || row.task.location_text;
  if (context) parts.push(context);
  return parts.join(' · ');
}

/**
 * Desktop right-hand pane for Today: what is next, what is coming up and the
 * open work still on the day. It sits beside the timeline at wide widths and is
 * not rendered on phones, so the mobile composition is unchanged.
 */
export default function TodayContextPane({
  rows,
  commitments = [],
  nextWork = null,
  selectedTaskId = null,
  onOpenDetails,
  isLoading = false,
}: TodayContextPaneProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  const openRows = rows.filter((row) => row.task.status !== 'done');
  const nextRow =
    (nextWork?.nextTaskId ? openRows.find((row) => row.task.id === nextWork.nextTaskId) : null) ||
    openRows.find((row) => row.nextEvidence?.isNext) ||
    null;

  const orderedCommitments = [...commitments]
    .filter((item) => !item.all_day)
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const upcoming = nowMs == null
    ? orderedCommitments
    : orderedCommitments.filter((item) => new Date(item.end_at).getTime() > nowMs);
  const allDay = commitments.filter((item) => item.all_day);
  const nextCommitment = upcoming[0] ?? allDay[0] ?? null;
  const shownCommitments = [...upcoming, ...allDay].slice(0, 5);

  return (
    <aside className="today-context-pane" aria-label="Today context" data-testid="today-context-pane">
      <header className="today-context-pane__head">
        <span className="today-context-pane__eyebrow">TODAY AT A GLANCE</span>
        <h2>Next and open work</h2>
      </header>

      <section className="today-context-pane__section" aria-labelledby="today-context-next-title">
        <h3 id="today-context-next-title">What&rsquo;s next</h3>
        {isLoading && !nextRow && !nextCommitment ? (
          <div className="today-context-pane__skeleton" aria-hidden="true"><span /><span /><span /></div>
        ) : nextRow ? (
          <article className="today-context-pane__next">
            <span className="today-context-pane__kicker">{nextRow.nextEvidence?.isNext ? 'NEXT' : 'UP NEXT'}</span>
            <strong>{nextRow.task.text}</strong>
            <small>{rowMeta(nextRow) || 'No time set'}</small>
            <button
              type="button"
              className="today-context-pane__open"
              onClick={() => onOpenDetails(nextRow.task.id)}
            >
              Open task
            </button>
          </article>
        ) : nextCommitment ? (
          <article className="today-context-pane__next">
            <span className="today-context-pane__kicker">COMING UP</span>
            <strong>
              {nextCommitment.href
                ? <Link href={nextCommitment.href}>{nextCommitment.title}</Link>
                : nextCommitment.title}
            </strong>
            <small>{[commitmentTime(nextCommitment), commitmentKindLabel(nextCommitment.commitmentType)].filter(Boolean).join(' · ')}</small>
          </article>
        ) : (
          <p className="today-context-pane__empty">Nothing else is planned today.</p>
        )}
      </section>

      <section className="today-context-pane__section" aria-labelledby="today-context-coming-title">
        <header className="today-context-pane__section-head">
          <h3 id="today-context-coming-title">Coming up</h3>
          <span>{shownCommitments.length}</span>
        </header>
        {shownCommitments.length ? (
          <ul className="today-context-pane__commitments">
            {shownCommitments.map((item) => {
              const inner = (
                <>
                  <span className="today-context-pane__commitment-time">{commitmentTime(item)}</span>
                  <span className="today-context-pane__commitment-copy">
                    <strong>{item.title}</strong>
                    <small>{commitmentKindLabel(item.commitmentType)}</small>
                  </span>
                </>
              );
              return (
                <li key={item.id} className="today-context-pane__commitment" data-kind={item.commitmentType ?? 'meeting'}>
                  {item.href ? (
                    <Link href={item.href} className="today-context-pane__commitment-row">{inner}</Link>
                  ) : (
                    <div className="today-context-pane__commitment-row">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="today-context-pane__empty">No commitments left today.</p>
        )}
      </section>

      <section className="today-context-pane__section today-context-pane__section--work" aria-labelledby="today-context-work-title">
        <header className="today-context-pane__section-head">
          <h3 id="today-context-work-title">Open work</h3>
          <span>{openRows.length}</span>
        </header>
        {openRows.length ? (
          <ul className="today-context-pane__work">
            {openRows.map((row) => {
              const selected = selectedTaskId === row.task.id;
              return (
                <li key={row.task.id}>
                  <button
                    type="button"
                    className={`today-context-pane__work-row${selected ? ' is-selected' : ''}`}
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onOpenDetails(row.task.id)}
                  >
                    <span className="today-context-pane__work-state" data-status={row.task.status} aria-hidden="true" />
                    <span className="today-context-pane__work-copy">
                      <strong>{row.task.text}</strong>
                      <small>{rowMeta(row) || 'Open task'}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="today-context-pane__empty">
            {isLoading ? 'Loading your day…' : 'No open work. The day is clear.'}
          </p>
        )}
      </section>
    </aside>
  );
}
