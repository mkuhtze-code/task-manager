'use client';

import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import SurfaceDateCarousel from '@/components/SurfaceDateCarousel';

type Props = {
  selectedDate: string | null;
  onChange: (date: string | null) => void;
  className?: string;
  label?: string;
};

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

export default function SurfaceDatePicker({ selectedDate, onChange, className, label = 'Select date' }: Props) {
  const [open, setOpen] = useState(false);
  const dialogRef = useDialogA11y(() => setOpen(false));
  const today = localDateKey(new Date());
  const display = useMemo(() => {
    if (!selectedDate) return 'All dates';
    const [y,m,d] = selectedDate.split('-').map(Number);
    const date = new Date(y, m-1, d);
    return selectedDate === today ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }, [selectedDate, today]);

  return (
    <>
      <button type="button" className={className || 'surface-date-picker-pill'} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4" width="15" height="13" rx="2"/><path d="M6 2.5v3M14 2.5v3M2.5 8h15"/></svg>
        <span>{display}</span>
        <svg className="surface-date-picker-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg>
      </button>
      {open && typeof document !== 'undefined' ? createPortal(
        <div className="sheet-backdrop surface-date-picker-backdrop" onClick={() => setOpen(false)}>
          <div ref={dialogRef} className="capture-sheet surface-date-picker-sheet" role="dialog" aria-modal="true" aria-label="Choose a date" onClick={(event) => event.stopPropagation()}>
            <div className="task-detail-header surface-date-picker-heading">
              <div><p className="job-detail-kicker">Date navigation</p><h2>Choose a day</h2></div>
              <SheetDismiss onDismiss={() => setOpen(false)} label="Close" autoFocus />
            </div>
            <SurfaceDateCarousel selectedDate={selectedDate} onChange={(date) => { onChange(date); setOpen(false); }} />
            <div className="surface-date-picker-footer">
              <button type="button" className="btn-text" onClick={() => { onChange(null); setOpen(false); }}>All dates</button>
              <div className="surface-date-picker-footer-actions">
                {/* Calendar is a time lens on the day, so it opens from the one date
                    control. Link keeps the move client-side and applies basePath. */}
                <Link className="surface-date-picker-lens" href="/calendar" aria-label="Open the calendar lens" onClick={() => setOpen(false)}>Calendar</Link>
                <button type="button" className="btn btn-steel" onClick={() => setOpen(false)}>Done</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
      <style>{`
        .surface-date-picker-pill {
          display: inline-flex; align-items: center; justify-content: center; gap: 8px;
          min-height: 44px; max-width: 100%; padding: 8px 12px; touch-action: manipulation;
          border: 1px solid var(--line, #d5d9d8); border-radius: 999px;
          background: var(--paper, #fff); color: var(--ink, #1a2933);
          font: inherit; font-size: 13px; font-weight: 600; line-height: 1.2;
          cursor: pointer; touch-action: manipulation;
        }
        .surface-date-picker-pill svg { width: 16px; height: 16px; flex: 0 0 auto; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
        .surface-date-picker-pill span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .surface-date-picker-chevron { opacity: .65; }
        .surface-date-picker-backdrop {
          position: fixed; inset: 0; z-index: var(--z-sheet, 1000); display: flex; align-items: center; justify-content: center;
          padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
          background: rgba(12, 20, 25, .42);
          animation: today-date-fade var(--today-motion-std, 200ms) var(--today-ease, ease) both;
        }
        .surface-date-picker-sheet {
          position: relative; inset: auto; width: min(100%, 620px); max-height: min(82dvh, 640px);
          margin: auto; overflow-y: auto; overscroll-behavior: contain;
          border: 1px solid var(--line, #d5d9d8); border-radius: 20px;
          padding: 18px 16px max(16px, env(safe-area-inset-bottom));
          background: var(--paper, #f1efe6); color: var(--ink, #1a2933);
          animation: today-date-rise var(--today-motion-std, 200ms) var(--today-ease, ease) both;
        }
        .surface-date-picker-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .surface-date-picker-heading h2 { margin: 2px 0 0; font-size: 20px; }
        .surface-date-picker-footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 12px; }
        .surface-date-picker-footer-actions { display: flex; align-items: center; gap: 10px; }
        .surface-date-picker-lens { display: inline-flex; min-height: 44px; align-items: center; padding: 0 6px; color: var(--steel, #2451d4); font-size: 12px; font-weight: 650; text-decoration: underline; text-underline-offset: 2px; }
        .surface-date-picker-lens:hover { text-decoration-thickness: 2px; }
        .surface-date-picker-lens:focus-visible { outline: 2px solid var(--steel, #2451d4); outline-offset: 3px; border-radius: 6px; }
        .surface-date-picker-footer button { min-height: 44px; touch-action: manipulation; }
        .surface-date-carousel-wrap { min-width: 0; width: 100%; }
        .surface-date-tools { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin: 12px 0; }
        .surface-date-jump { display: flex; align-items: center; gap: 8px; color: var(--ink-muted, #667078); font-size: 12px; }
        .surface-date-jump input { min-width: 0; max-width: 100%; min-height: 44px; padding: 6px 8px; border: 1px solid var(--line, #d5d9d8); border-radius: 9px; background: var(--paper, #fff); color: var(--ink, #1a2933); font: inherit; }
        .surface-date-return { display: inline-flex; min-height: 44px; align-items: center; border: 0; padding: 0 4px; background: transparent; color: var(--steel, #2451d4); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
        .surface-date-carousel { display: flex; align-items: stretch; gap: 7px; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; padding: 8px 2px 14px; scrollbar-width: none; scroll-snap-type: x proximity; -webkit-overflow-scrolling: touch; }
        .surface-date-carousel::-webkit-scrollbar { display: none; }
        .surface-date-chip { flex: 0 0 66px; min-width: 0; min-height: 78px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 8px 4px; border: 1px solid var(--line, #d5d9d8); border-radius: 13px; background: var(--paper, #fff); color: var(--ink, #1a2933); font: inherit; cursor: pointer; scroll-snap-align: center; transition: border-color .15s ease, background .15s ease; }
        .surface-date-chip.is-active { border-color: var(--steel, #2451d4); background: var(--steel-wash, #e7ecff); box-shadow: inset 0 0 0 1px var(--steel, #2451d4); }
        .surface-date-chip.is-today:not(.is-active) { border-color: var(--steel, #2451d4); }
        .surface-date-weekday, .surface-date-month { color: var(--ink-muted, #667078); font-size: 10px; line-height: 1.2; }
        .surface-date-number { font-size: 20px; line-height: 1.15; font-weight: 700; font-variant-numeric: tabular-nums; }
        .surface-date-chip.is-active .surface-date-weekday, .surface-date-chip.is-active .surface-date-month { color: var(--steel-dark, #183da6); }
        .surface-date-chip:focus-visible, .surface-date-picker-pill:focus-visible { outline: 2px solid var(--steel, #2451d4); outline-offset: 3px; }
        @media (max-width: 700px) {
          .surface-date-picker-pill { min-height: 44px; padding: 7px 11px; font-size: 12px; }
          .surface-date-picker-backdrop { align-items: flex-end; padding: 0; }
          .surface-date-picker-sheet { width: 100%; max-height: min(78dvh, 620px); margin: 0; border-radius: 20px 20px 0 0; padding: 16px 14px max(16px, env(safe-area-inset-bottom)); }
          .surface-date-carousel { gap: 6px; }
          .surface-date-chip { flex-basis: 66px; min-height: 74px; }
        }
        @keyframes today-date-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes today-date-rise { from { opacity: .92; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @media (prefers-reduced-motion: reduce) { .surface-date-chip, .surface-date-picker-backdrop, .surface-date-picker-sheet { transition: none; animation: none; } }
      `}</style>
    </>
  );
}
