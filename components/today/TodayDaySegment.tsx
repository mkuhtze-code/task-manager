'use client';

import type { CSSProperties, ReactNode } from 'react';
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
  const visualLoad = Math.pow(loadRatio, 0.72);
  const loadBand = segment.loadMins === 0 && itemCount === 0 ? 'empty' : loadRatio >= 0.72 ? 'high' : loadRatio >= 0.36 ? 'medium' : 'low';
  const currentMinute = new Date().getHours() * 60 + new Date().getMinutes();
  const isCurrentWindow = segment.id !== 'flexible' && currentMinute >= segment.range[0] && currentMinute < segment.range[1];
  const stateLabel = loadBand === 'high' ? 'Heavy' : loadBand === 'medium' ? 'Occupied' : loadBand === 'low' ? 'Light' : 'Open';
  const visualState = focused ? 'focused' : subordinate ? 'subordinate' : isCurrentWindow ? 'current' : loadBand === 'high' ? 'high-load' : loadBand === 'empty' ? 'empty' : 'open-capacity';

  return (
    <section
      className={`today-day-object__segment${focused ? ' is-focused' : ''}${subordinate ? ' is-subordinate' : ''}`}
      data-segment-id={segment.id}
      data-load-mins={segment.loadMins}
      data-load-band={loadBand}
      data-current-window={isCurrentWindow ? 'true' : undefined}
      data-has-content={itemCount > 0 ? 'true' : 'false'}
      style={{
        '--day-load': visualLoad,
        '--day-load-percent': `${Math.round(visualLoad * 100)}%`,
        borderLeftWidth: `${2 + Math.round(visualLoad * 7)}px`,
        backgroundColor: `color-mix(in srgb, var(--ins-steel, #2451d4) ${Math.round(visualLoad * 20)}%, var(--ins-paper, #f1efe6))`,
      } as CSSProperties}
      aria-label={segment.label}
    >
      <button
        type="button"
        className="today-day-object__segment-head"
        aria-pressed={focused}
        style={{ minHeight: `${52 + Math.round(visualLoad * 20)}px` }}
        onClick={onToggleFocus}
      >
        <span className="today-day-object__index">{String(index + 1).padStart(2, '0')}</span>
        <strong>{segment.label}</strong>
        <span className="today-day-object__load" aria-label={`${segment.loadMins} minutes of load across ${itemCount} items`}>
          <span className="today-day-object__load-track" data-load-band={loadBand} aria-hidden="true">
            <span style={{ width: `${Math.round(loadRatio * 100)}%` }} />
          </span>
          <span className="today-day-object__load-state" aria-hidden="true">{stateLabel}</span>
          {itemCount}
        </span>
        <span aria-hidden="true">{focused ? '−' : '+'}</span>
      </button>

      <div className="today-day-object__segment-content">
      {segment.id === 'flexible' && itemCount > 0 ? <p className="today-day-object__flexible-note">Holding · {itemCount} {itemCount === 1 ? 'item' : 'items'}</p> : null}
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
        <p className="today-day-object__empty">{segment.id === 'flexible' ? 'Holding capacity' : 'Open capacity'}</p>
      ) : null}
      </div>
    </section>
  );
}
