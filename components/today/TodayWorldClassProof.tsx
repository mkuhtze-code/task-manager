'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { TodayHeader } from '@/components/TodayHeader';
import { TodayLiveShell } from '@/components/today/TodayLiveShell';

type ProofState = 'planned' | 'over' | 'empty' | 'outside' | 'loading' | 'error';

export function TodayWorldClassProof({ state = 'over' }: { state?: ProofState }) {
  const rowElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => { const update = () => setIsDesktop(window.innerWidth >= 768); update(); window.addEventListener('resize', update); return () => window.removeEventListener('resize', update); }, []);
  const today = new Date();
  const isWorkDay = state !== 'outside';
  const overloaded = state === 'over';
  const tasks = useMemo(() => state === 'empty' || state === 'outside' ? [] : [
    { id: 'proof-1', text: 'Prepare the warranty schedule', status: 'pending', source: 'planned', estimate_mins: 45, logged_mins: 0, started_at: null, due_today: true, order_index: 1, created_at: today.toISOString(), due_date: null, surface_date: today.toISOString().slice(0,10), intended_time: '09:15', location_text: 'Office', lat: null, lng: null, requires_visit: false, drive_mins_to_next: 0, route_polyline: null, info: '', job_id: 'proof-job', original_input: null, time_role: 'act', trigger_condition: null },
    { id: 'proof-2', text: 'Call the supplier about the revised delivery', status: 'pending', source: 'planned', estimate_mins: 25, logged_mins: 0, started_at: null, due_today: true, order_index: 2, created_at: today.toISOString(), due_date: null, surface_date: today.toISOString().slice(0,10), intended_time: '11:30', location_text: null, lat: null, lng: null, requires_visit: null, drive_mins_to_next: 0, route_polyline: null, info: '', job_id: null, original_input: null, time_role: 'act', trigger_condition: null },
    { id: 'proof-3', text: 'Review the site measurements', status: 'pending', source: 'planned', estimate_mins: 60, logged_mins: 0, started_at: null, due_today: true, order_index: 3, created_at: today.toISOString(), due_date: null, surface_date: today.toISOString().slice(0,10), intended_time: '14:00', location_text: 'Mellons Bay', lat: null, lng: null, requires_visit: true, drive_mins_to_next: 15, route_polyline: null, info: '', job_id: 'proof-job', original_input: null, time_role: 'act', trigger_condition: null },
    { id: 'proof-4', text: 'Send the updated estimate', status: 'pending', source: 'planned', estimate_mins: 30, logged_mins: 0, started_at: null, due_today: true, order_index: 4, created_at: today.toISOString(), due_date: null, surface_date: today.toISOString().slice(0,10), intended_time: '18:15', location_text: null, lat: null, lng: null, requires_visit: null, drive_mins_to_next: 0, route_polyline: null, info: '', job_id: null, original_input: null, time_role: 'act', trigger_condition: null },
  ], [state]);
  const rows = tasks.map((task: any, index) => ({
    task, index, remainingForThis: task.estimate_mins, liveLogged: 0, overCap: false,
    sequentialFit: 'in' as const, dueLabel: null, fitLabel: null, fitReason: null,
    anyActive: false, subs: [], learnedHint: null, learnedPlanMins: null,
    jobLabel: task.job_id ? 'Warranty programme' : null, expanded: false,
    isLocated: !!task.location_text, locatedIdx: task.location_text ? index : -1,
  }));
  const rowProps: any = {
    rows, driveFromBaseMins: 0, onComplete: () => {}, onStart: () => {}, onStop: () => {},
    onOpenDetails: () => {}, geoAware: false, originLabel: 'Office', returnLabel: null,
    locatedInOrder: tasks.filter((task: any) => task.location_text), onToggleSubtaskDone: () => {},
    onSaveInfo: () => {}, onToggleExpand: () => {}, sortMode: 'manual',
    orderedIds: tasks.map((task: any) => task.id), rowElsRef,
    dragRowStyle: () => ({}), handleDragHandlePointerDown: () => {},
    handleDragHandlePointerMove: () => {}, handleDragHandlePointerUp: () => {},
  };
  const commitments = state === 'empty' || state === 'outside' ? [] : [{
    id: 'proof-meeting', title: 'Supplier coordination', start_at: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 10, 30).toISOString(),
    end_at: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 11, 0).toISOString(),
    all_day: false, kind: 'meeting' as const, jobLabel: 'Warranty programme',
  }];
  const usable = state === 'over' ? 240 : state === 'outside' ? 0 : 420;
  const planned = state === 'over' ? 300 : rows.reduce((sum, row) => sum + row.remainingForThis, 0);
  const fixed = state === 'over' ? 0 : 30;
  const committed = planned + fixed;
  const dayDepth = { clockRemainingMins: usable, usableMins: usable, fixedMins: fixed, plannedTaskMins: planned, travelMins: 0, committedMins: committed, fitsNow: [], dayRead: null, commitmentMarkers: [] };
  return (
    <main className="today-world-class-proof" data-testid="today-world-class-proof" data-proof-state={state}>
      <TodayHeader
        overloaded={overloaded}
        weekdayLabel={today.toLocaleDateString(undefined, { weekday: 'long' })}
        dateOnlyLabel={today.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
        isWorkDay={isWorkDay}
        minutesLeftToday={usable}
        remainingWorkMins={committed}
        nowPercent={0.38}
        planWidthPercent={0.42}
        workStart="08:00"
        workEnd="17:00"
        geoAware={false}
        recalculatingRoute={false}
        currentBaseLabel={null}
        onRecalcRoute={() => {}}
        routeError={null}
        hasRoute={false}
        onViewMap={() => {}}
        datePickerControl={<button type="button">Change day</button>}
        userId="proof"
        commitments={commitments}
        onRealityCheck={() => {}}
        showRealityCheck={state !== 'outside'}
        isDesktop={isDesktop}
        compactDayObject
        dayDepth={dayDepth}
      />
      <TodayLiveShell
        taskLoadError={state === 'error' ? 'The day could not be refreshed. Your last saved plan is still here.' : null}
        overloaded={overloaded}
        outsideWorkHours={state === 'outside'}
        isDesktop={isDesktop}
        rowProps={rowProps}
        commitments={commitments as any}
        onCapture={() => {}}
        captureOpen={false}
        isLoading={state === 'loading'}
        onCarry={() => {}}
        onDismissMetadata={() => {}}
      />
    </main>
  );
}
