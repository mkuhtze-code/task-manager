'use client';

import type { ReactNode } from 'react';
import { fmtClock, fmtMins } from '@/lib/timeFormat';
import { commitmentDurationMins, type DayObjectCommitment, type DayObjectSegment } from '@/lib/today/dayObject';
import type { TodayTaskRowModel } from '@/components/today/TodayTaskRows';

type Props = {
  segment: DayObjectSegment<TodayTaskRowModel, DayObjectCommitment>;
  index: number;
  peakSegmentLoad: number;
  focused: boolean;
  subordinate: boolean;
  onToggleFocus: () => void;
  renderRows: (rows: TodayTaskRowModel[]) => ReactNode;
};

function localClock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return fmtClock(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
}

export function TodayDaySegment({
  segment,
  index,
  peakSegmentLoad,
  focused,
  subordinate,
  onToggleFocus,
  renderRows,
}: Props) {
  const itemCount = segment.rows.length + segment.commitments.length;
  const loadRatio = Math.max(0, Math.min(1, segment.loadMins / peakSegmentLoad));
  const loadBand = loadRatio >= 0.72 ? 'high' : loadRatio >= 0.36 ? 'medium' : segment.loadMins > 0 ? 'low' : 'open';

  return (
    <section
      className={`today-day-object__segment${focused ? ' is-focused' : ''}${subordinate ? ' is-subordinate' : ''}`}
      data-segment-id={segment.id}
      data-load-mins={segment.loadMins}
      data-load-band={loadBand}
      style={{
        borderLeftWidth: `${2 + Math.round(loadRatio * 5)}px`,
        backgroundColor: `color-mix(in srgb, var(--ins-steel, #2451d4) ${Math.round(loadRatio * 11)}%, var(--ins-paper, #f1efe6))`,
      }}
      aria-label={segment.label}
    >
      <button
        type="button"
        className="today-day-object__segment-head"
        aria-pressed={focused}
        aria-expanded={focused}
        aria-controls={`today-segment-content-${segment.id}`}
        style={{ minHeight: `${54 + Math.round(loadRatio * 18)}px` }}
        onClick={onToggleFocus}
      >
        <span className="today-day-object__index">{String(index + 1).padStart(2, '0')}</span>
        <strong>{segment.label}</strong>
        <span className="today-day-object__load" aria-label={`${segment.loadMins} minutes of load across ${itemCount} items`}>
          <span className="today-day-object__load-track" data-load-band={loadBand} aria-hidden="true">
            <span style={{ width: `${Math.round(loadRatio * 100)}%` }} />
          </span>
          {itemCount}
        </span>
        <span aria-hidden="true">{focused ? '−' : '+'}</span>
      </button>

      <div id={`today-segment-content-${segment.id}`} className="today-day-object__segment-content">
      {segment.commitments.length ? (
        <div className="today-day-object__commitments">
          {segment.commitments.map((commitment) => {
            const duration = commitmentDurationMins(commitment);
            const content = (
              <>
                <time dateTime={commitment.start_at}>{localClock(commitment.start_at)}</time>
                <span className="today-day-object__commitment-title">{commitment.title}</span>
                <span className="today-day-object__commitment-duration">{duration > 0 ? fmtMins(duration) : ''}</span>
              </>
            );
            return commitment.href
              ? <a key={commitment.id} className="today-day-object__commitment" href={commitment.href}>{content}</a>
              : <div key={commitment.id} className="today-day-object__commitment">{content}</div>;
          })}
        </div>
      ) : null}

      {segment.rows.length ? renderRows(segment.rows) : null}
      {!segment.rows.length && !segment.commitments.length ? (
        <p className="today-day-object__empty">No planned work</p>
      ) : null}
      </div>
    </section>
  );
}
