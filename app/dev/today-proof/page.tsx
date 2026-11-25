'use client';

import { useMemo, useRef } from 'react';
import type { ComponentProps } from 'react';
import { TodayInstrument } from '@/components/today/TodayInstrument';
import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';
import SystemDock from '@/components/instrument/SystemDock';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import type { Task } from '@/lib/taskTypes';
import type { DayObjectCommitment } from '@/lib/today/dayObject';

const localDateTime = (hour: number, minute: number) =>
  new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), hour, minute).toISOString();

function demoRow(id: string, text: string, time: string, minutes: number, jobLabel: string, index: number): TodayTaskRowModel {
  const task = {
    id, text, intended_time: time, time_role: 'fixed', status: 'open',
    estimate_mins: minutes, location_text: null, job_id: 'demo-job',
    trigger_condition: null, lat: null, lng: null, drive_mins_to_next: 0,
  } as unknown as Task;
  return {
    task, index, remainingForThis: minutes, liveLogged: 0, overCap: false,
    sequentialFit: 'in', dueLabel: null, fitLabel: 'Fits today', fitReason: null,
    anyActive: false, subs: [], learnedHint: null, learnedPlanMins: null,
    jobLabel, expanded: false, isLocated: false, locatedIdx: -1,
  };
}

export default function TodayConstructionProofPage() {
  const rowElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const rows = useMemo(() => [
    demoRow('brief', 'Review the client brief', '09:20', 35, 'Client work', 0),
    demoRow('proposal', 'Send the revised proposal', '13:35', 30, 'Client work', 1),
    demoRow('schedule', 'Confirm delivery schedule', '15:40', 25, 'Operations', 2),
    demoRow('tomorrow', 'Prepare tomorrow’s handover', '19:10', 20, 'Operations', 3),
  ], []);
  const rowProps = {
    rows, driveFromBaseMins: 0, onComplete: () => {}, onStart: () => {},
    onStop: () => {}, onOpenDetails: () => {}, geoAware: false,
    originLabel: 'Home', returnLabel: null, locatedInOrder: [],
    onToggleSubtaskDone: () => {}, onSaveInfo: () => {},
    onToggleExpand: () => {}, sortMode: 'manual', orderedIds: rows.map(row => row.task.id),
    rowElsRef, dragRowStyle: () => ({}), handleDragHandlePointerDown: () => {},
    handleDragHandlePointerMove: () => {}, handleDragHandlePointerUp: () => {},
  } as unknown as ComponentProps<typeof TodayPeriodBoard>['rowProps'];
  const commitments: DayObjectCommitment[] = [
    { id: 'all-day', title: 'Launch preparation', start_at: localDateTime(0, 0), end_at: localDateTime(23, 59), all_day: true },
    { id: 'review', title: 'Project review', start_at: localDateTime(14, 0), end_at: localDateTime(14, 30), all_day: false, kind: 'meeting' },
  ];

  return (
    <main style={{ width: '100%', maxWidth: 920, margin: '0 auto', padding: '0 16px' }}>
      <TodayInstrument
        weekdayLabel={new Date().toLocaleDateString('en-NZ', { weekday: 'long' })}
        dateOnlyLabel={new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}
        isWorkDay
        minutesLeftToday={270}
        remainingWorkMins={210}
        overloaded={false}
        capacityProgress01={0.78}
        datePickerControl={<button type="button">Choose date</button>}
        secondary={
          <div className="today-redesign-mobile__controls" data-testid="today-header-utility-row">
            <button type="button" className="today-closeout-primary"><strong>Close the day</strong><span>Planned vs actual</span></button>
            <div className="today-redesign-mobile__quick-actions"><button type="button">More</button></div>
          </div>
        }
      />
      <TodayPeriodBoard
        taskLoadError={null}
        isDesktop={false}
        rowProps={rowProps}
        commitments={commitments}
        onCapture={() => {}}
        onCarry={() => {}}
        onDismissMetadata={() => {}}
      />
      <SystemDock lens="today" />
    </main>
  );
}
