'use client';

import { useMemo, useState } from 'react';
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
      {open ? (
        <div className="sheet-backdrop surface-date-picker-backdrop" onClick={() => setOpen(false)}>
          <div ref={dialogRef} className="capture-sheet surface-date-picker-sheet" role="dialog" aria-modal="true" aria-label="Choose a date" onClick={(event) => event.stopPropagation()}>
            <div className="task-detail-header surface-date-picker-heading">
              <div><p className="job-detail-kicker">Date navigation</p><h2>Choose a day</h2></div>
              <SheetDismiss onDismiss={() => setOpen(false)} label="Close" autoFocus />
            </div>
            <SurfaceDateCarousel selectedDate={selectedDate} onChange={(date) => { onChange(date); setOpen(false); }} />
            <div className="surface-date-picker-footer">
              <button type="button" className="btn-text" onClick={() => { onChange(null); setOpen(false); }}>All dates</button>
              <button type="button" className="btn btn-steel" onClick={() => setOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
