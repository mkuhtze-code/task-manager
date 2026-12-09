'use client';

/**
 * The day dial: a full-screen view of the time left in the day.
 * It opens from the capacity ring in the Today header.
 */

import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TodayCapacityPresentation } from '@/lib/todayCapacityPresentation';
import { fmtMins } from '@/lib/timeFormat';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import './DayDial.css';

const SIZE = 280;
const CENTER = SIZE / 2;
const RADIUS = 112;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export type DayDialProps = {
  open: boolean;
  onClose: () => void;
  capacity: TodayCapacityPresentation;
  progress01?: number | null;
  remainingWorkMins: number;
  minutesLeftToday: number;
  isWorkDay: boolean;
  weekdayLabel: string;
  dateOnlyLabel: string;
  readLabel?: string | null;
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function DayDial({
  open,
  onClose,
  capacity,
  progress01 = null,
  remainingWorkMins,
  minutesLeftToday,
  isWorkDay,
  weekdayLabel,
  dateOnlyLabel,
  readLabel = null,
}: DayDialProps) {
  const titleId = useId();
  const dialogRef = useDialogA11y(onClose, { trapFocus: open });
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => {
      cancelAnimationFrame(frame);
      setMounted(false);
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const ratio =
    progress01 != null && Number.isFinite(progress01)
      ? clamp01(progress01)
      : remainingWorkMins + minutesLeftToday > 0
        ? clamp01(remainingWorkMins / (remainingWorkMins + minutesLeftToday))
        : 0;

  const overMins = Math.max(0, remainingWorkMins - Math.max(minutesLeftToday, 0));
  const isOver = capacity.state === 'over' || overMins > 0;
  const isClear = capacity.state === 'clear';
  const isOutside = capacity.state === 'outside';
  const loadPct = Math.round(ratio * 100);
  const angle = ratio * 360;
  const needleX = CENTER + RADIUS * Math.cos((angle - 90) * (Math.PI / 180));
  const needleY = CENTER + RADIUS * Math.sin((angle - 90) * (Math.PI / 180));

  const headline = isOutside
    ? 'Outside'
    : isOver
      ? fmtMins(overMins)
      : isClear
        ? 'Clear'
        : fmtMins(Math.max(minutesLeftToday, 0));
  const kicker = isOutside
    ? 'Outside work hours'
    : isOver
      ? 'Over the workday'
      : isClear
        ? 'Nothing left to fit'
        : 'Left in the day';

  return createPortal(
    <div className="day-dial" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="day-dial__card"
        data-open={mounted ? 'true' : 'false'}
        data-state={capacity.state}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="day-dial__head">
          <div>
            <p className="day-dial__eyebrow">The day</p>
            <h2 id={titleId}>{weekdayLabel}, {dateOnlyLabel}</h2>
          </div>
          <button type="button" className="day-dial__close" onClick={onClose} aria-label="Close the day dial">
            ×
          </button>
        </header>

        <div className="day-dial__stage">
          <svg className="day-dial__svg" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
            <defs>
              <linearGradient id="dayDialArc" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#9fd0ff" />
                <stop offset="55%" stopColor="#f4f8ff" />
                <stop offset="100%" stopColor="#ffd7a8" />
              </linearGradient>
              <filter id="dayDialGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <circle className="day-dial__track" cx={CENTER} cy={CENTER} r={RADIUS} />
            <circle className="day-dial__inner" cx={CENTER} cy={CENTER} r={RADIUS - 26} />

            {Array.from({ length: 60 }, (_, index) => {
              const hour = index % 5 === 0;
              const length = hour ? 12 : 5;
              const radians = (index * 6 - 90) * (Math.PI / 180);
              const outer = RADIUS + 16;
              const inner = outer - length;
              return (
                <line
                  key={index}
                  className={hour ? 'day-dial__tick is-hour' : 'day-dial__tick'}
                  x1={CENTER + outer * Math.cos(radians)}
                  y1={CENTER + outer * Math.sin(radians)}
                  x2={CENTER + inner * Math.cos(radians)}
                  y2={CENTER + inner * Math.sin(radians)}
                />
              );
            })}

            {!isClear && !isOutside && ratio > 0 ? (
              <g transform={`rotate(-90 ${CENTER} ${CENTER})`}>
                <circle
                  className="day-dial__arc"
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
                  strokeDashoffset={mounted ? CIRCUMFERENCE * (1 - ratio) : CIRCUMFERENCE}
                />
              </g>
            ) : null}

            {!isClear && !isOutside ? (
              <g className="day-dial__needle">
                <line x1={CENTER} y1={CENTER} x2={needleX} y2={needleY} />
                <circle className="day-dial__needle-dot" cx={needleX} cy={needleY} r="7" />
                <circle className="day-dial__needle-core" cx={needleX} cy={needleY} r="3" />
              </g>
            ) : null}
          </svg>

          <div className="day-dial__centre">
            <span className="day-dial__kicker">{kicker}</span>
            <strong className="day-dial__headline">{headline}</strong>
            <span className="day-dial__load">{isWorkDay ? `${loadPct}% of the rest of the day` : 'Outside work hours'}</span>
          </div>
        </div>

        {readLabel ? <p className="day-dial__read">{readLabel}</p> : null}

        <div className="day-dial__stats">
          <div>
            <span>Committed</span>
            <strong>{fmtMins(Math.max(remainingWorkMins, 0))}</strong>
          </div>
          <div>
            <span>Workday left</span>
            <strong>{isWorkDay ? fmtMins(Math.max(minutesLeftToday, 0)) : 'Outside'}</strong>
          </div>
          <div data-state={capacity.state}>
            <span>{isOver ? 'Over by' : 'Room'}</span>
            <strong>{isOver ? fmtMins(overMins) : fmtMins(Math.max(minutesLeftToday - remainingWorkMins, 0))}</strong>
          </div>
        </div>

        <p className="day-dial__note">
          {isOver
            ? 'More work is committed than the workday can hold. Move a task or shorten one.'
            : isClear
              ? 'No timed work is committed for the rest of the day.'
              : 'Committed work still fits in the time that is left.'}
        </p>
      </div>
    </div>,
    document.body,
  );
}
