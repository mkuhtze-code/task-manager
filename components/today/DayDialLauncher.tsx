'use client';

import { useRef, useState, type ReactNode } from 'react';
import { DayDial } from '@/components/today/DayDial';
import type { DayDialData, DayDialSegment } from '@/lib/today/dayDial';
import { emitWalkthroughAction } from '@/lib/help/walkthrough';

type DayDialLauncherProps = {
  triggerClassName: string;
  triggerLabel?: string;
  triggerTestId?: string;
  triggerData?: Record<string, string | undefined>;
  dial: DayDialData;
  weekdayLabel: string;
  dateOnlyLabel: string;
  readLabel?: string | null;
  onOpenTask?: (taskId: string) => void;
  onAddWork?: () => void;
  onOpenMap?: () => void;
  onEditCommitment?: (meetingId: string) => void;
  onOpenSegment?: (segment: DayDialSegment) => void;
  onPullTaskIntoGap?: (taskId: string, startMs: number) => Promise<boolean | void> | boolean | void;
  children: ReactNode;
};

/** One trigger and sheet owner for both the phone hero and the desktop Today header. */
export function DayDialLauncher({
  triggerClassName,
  triggerLabel = 'Open the day dial',
  triggerTestId,
  triggerData,
  dial,
  weekdayLabel,
  dateOnlyLabel,
  readLabel = null,
  onOpenTask,
  onAddWork,
  onOpenMap,
  onEditCommitment,
  onOpenSegment,
  onPullTaskIntoGap,
  children,
}: DayDialLauncherProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeDial = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        data-walkthrough="day-dial"
        data-testid={triggerTestId}
        {...triggerData}
        onClick={() => {
          emitWalkthroughAction('dial-open');
          setOpen(true);
        }}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
      >
        {children}
      </button>
      <DayDial
        open={open}
        onClose={closeDial}
        onNavigate={() => setOpen(false)}
        data={dial}
        weekdayLabel={weekdayLabel}
        dateOnlyLabel={dateOnlyLabel}
        readLabel={readLabel}
        onOpenTask={onOpenTask}
        onAddWork={onAddWork}
        onOpenMap={onOpenMap}
        onEditCommitment={onEditCommitment}
        onOpenSegment={onOpenSegment}
        onPullTaskIntoGap={onPullTaskIntoGap}
      />
    </>
  );
}
