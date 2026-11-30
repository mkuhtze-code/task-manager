'use client';

import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { fmtClock, fmtMins } from '@/lib/timeFormat';
import { commitmentDurationMins, type DayObjectCommitment, type DayObjectSegment } from '@/lib/today/dayObject';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';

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

function clockMinute(value: string): number {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getHours() * 60 + date.getMinutes();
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
  const rangeMinutes = Math.max(0, segment.range[1] - segment.range[0]);
  const isDisposition = rangeMinutes === 0;
  const loadBand = segment.loadMins === 0 && itemCount === 0 ? 'empty' : loadRatio >= .72 ? 'high' : loadRatio >= .36 ? 'medium' : 'low';
  const massStyle = {
    '--day-load': loadRatio,
    '--day-load-percent': `${Math.round(loadRatio * 100)}%`,
    '--day-segment-minutes': rangeMinutes,
    '--day-mass-height': `${segment.loadMins > 0 ? Math.round(20 + loadRatio * 66) : 0}%`,
  } as CSSProperties;

  return (
    <div
      className={`today-day-object__segment${focused ? ' is-focused' : ''}${subordinate ? ' is-subordinate' : ''}${isDisposition ? ' is-disposition' : ''}`}
      data-segment-id={segment.id}
      data-load-mins={segment.loadMins}
      data-load-band={loadBand}
      data-has-content={itemCount > 0 ? 'true' : 'false'}
      style={massStyle}
      role="group"
      aria-label={segment.label}
    >
      <div className="today-day-object__region-label">
        <button
          type="button"
          className="today-day-object__region-focus"
          aria-pressed={focused}
          aria-label={focused ? `Return to full day from ${segment.label}` : `Focus ${segment.label}`}
          onClick={onToggleFocus}
        >
          <span className="today-day-object__index">{String(index + 1).padStart(2, '0')}</span>
          <strong>{segment.label}</strong>
          {!isDisposition ? <span className="today-day-object__range">{fmtClock(`${String(Math.floor(segment.range[0] / 60)).padStart(2, '0')}:${String(segment.range[0] % 60).padStart(2, '0')}`)}–{segment.range[1] === 1440 ? '24:00' : fmtClock(`${String(Math.floor(segment.range[1] / 60)).padStart(2, '0')}:${String(segment.range[1] % 60).padStart(2, '0')}`)}</span> : null}
        </button>
        <span className="today-day-object__secondary-load" aria-label={`${segment.loadMins} minutes across ${itemCount} items`}>
          {fmtMins(segment.loadMins)}
        </span>
      </div>

      {!isDisposition ? (
        <div className="today-day-object__region-body">
          <div className="today-day-object__mass" aria-hidden="true" data-load-band={loadBand} />
          {segment.commitments.map((commitment) => {
            const start = clockMinute(commitment.start_at);
            const duration = commitmentDurationMins(commitment);
            const top = rangeMinutes ? Math.max(0, Math.min(100, ((start - segment.range[0]) / rangeMinutes) * 100)) : 0;
            const height = rangeMinutes ? Math.max(5, Math.min(100 - top, (duration / rangeMinutes) * 100)) : 5;
            const style = { top: `${top}%`, height: `${height}%` } as CSSProperties;
            const content = (
              <>
                <time dateTime={commitment.start_at}>{localClock(commitment.start_at)}</time>
                <strong title={commitment.title}>{commitment.title}</strong>
                <span>{duration > 0 ? fmtMins(duration) : ''}</span>
              </>
            );
            return commitment.href
              ? <Link key={commitment.id} className="today-day-object__commitment" style={style} href={commitment.href}>{content}</Link>
              : <div key={commitment.id} className="today-day-object__commitment" style={style}>{content}</div>;
          })}
          {segment.rows.length ? <div className="today-day-object__task-marks">{renderRows(segment.rows)}</div> : null}
          {itemCount === 0 ? <span className="today-day-object__open-space">Open</span> : null}
        </div>
      ) : (
        <div className="today-day-object__disposition-body">
          <p>{segment.id === 'carry' ? 'Carry forward' : segment.id === 'later' ? 'No room left today' : segment.id === 'blocked' ? 'Blocked by a commitment or missing details' : 'Needs a time'}</p>
          {segment.rows.length ? <div className="today-day-object__task-marks">{renderRows(segment.rows)}</div> : null}
        </div>
      )}
    </div>
  );
}
