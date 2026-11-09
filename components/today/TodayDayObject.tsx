'use client';

import { TodayFigureMarks, type TodayFigureMarksProps } from '@/components/today/TodayFigureMarks';
import { TodayDaySegment } from '@/components/today/TodayDaySegment';
import { TodayDayAllDayCommitments } from '@/components/today/TodayDayAllDayCommitments';
import { useEffect, useRef, useState } from 'react';
import { parseDroppedEmail, type DroppedEmail } from '@/lib/capture/parseDroppedEmail';
import { deriveDayObjectSegments, type DayObjectCommitment } from '@/lib/today/dayObject';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import type { Task } from '@/lib/taskTypes';

type TodayDayObjectProps = {
  taskLoadError: string | null;
  isDesktop: boolean;
  rowProps: TodayFigureMarksProps & {
    driveFromBaseMins: number;
    onComplete: (taskId: string) => void;
    onStart: (taskId: string) => void;
    onStop: (taskId: string) => void;
    onOpenDetails: (taskId: string) => void;
    geoAware: boolean;
    originLabel: string;
    returnLabel: string | null;
    locatedInOrder: Task[];
    onToggleSubtaskDone: (...args: any[]) => void;
    onSaveInfo: (...args: any[]) => void;
  };
  commitments?: DayObjectCommitment[];
  liveDayPlan?: LiveDayPlan;
  onEmailDrop?: (email: DroppedEmail) => void;
  onCapture?: () => void;
  onCarry: (taskId: string) => void;
  onDismissMetadata: (taskId: string, field: 'time' | 'location' | 'job') => void;
};

export function TodayDayObject({
  taskLoadError,
  isDesktop,
  rowProps,
  commitments = [],
  liveDayPlan,
  onEmailDrop,
  onCapture,
  onCarry,
  onDismissMetadata,
}: TodayDayObjectProps) {
  const [emailDragActive, setEmailDragActive] = useState(false);
  const [focusedSegment, setFocusedSegment] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const actionSurfaceRef = useRef<HTMLElement | null>(null);
  const actionOriginRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!selectedTaskId || !actionSurfaceRef.current) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    actionSurfaceRef.current.scrollIntoView({ block: 'nearest', behavior });
  }, [selectedTaskId]);

  useEffect(() => {
    if (!selectedTaskId && !focusedSegment) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelectedTaskId(null);
      setFocusedSegment(null);
      actionOriginRef.current?.focus();
      actionOriginRef.current = null;
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selectedTaskId, focusedSegment]);

  const orderedCommitments = [...commitments].sort((a, b) => {
    if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
    return new Date(a.start_at).getTime() - new Date(b.start_at).getTime();
  });
  const allDayCommitments = orderedCommitments.filter((commitment) => commitment.all_day);
  const segments = deriveDayObjectSegments(rowProps.rows, orderedCommitments, rowProps.driveFromBaseMins, liveDayPlan);
  const daySegments = segments.filter((segment) => segment.range[1] > segment.range[0]);
  const dispositionSegments = segments.filter((segment) => segment.range[1] === segment.range[0]);
  const peakSegmentLoad = Math.max(1, ...segments.map((segment) => segment.loadMins));
  const now = new Date();
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const selected = selectedTaskId ? rowProps.rows.find((row) => row.task.id === selectedTaskId) : null;
  const closeSelected = () => {
    setSelectedTaskId(null);
    actionOriginRef.current?.focus();
    actionOriginRef.current = null;
  };
  const toggleSelectedTask = (taskId: string) => {
    if (selectedTaskId === taskId) {
      closeSelected();
      return;
    }
    actionOriginRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedTaskId(taskId);
  };

  const renderItemActions = (taskId: string) => {
    if (!selected || selected.task.id !== taskId) return null;
    return (
      <aside id={`today-item-actions-${selected.task.id}`} ref={actionSurfaceRef} className="today-day-object__item-actions" aria-label={`Actions for ${selected.task.text}`} aria-live="polite">
        <div className="today-day-object__item-heading"><span className="today-day-object__eyebrow">SELECTED ITEM</span><button type="button" aria-label="Close actions" onClick={closeSelected}>×</button></div>
        <strong>{selected.task.text}</strong>
        {selected.task.trigger_condition ? <p className="today-day-object__trigger">Waiting for: {selected.task.trigger_condition}</p> : null}
        <div className="today-day-object__actions">
          {selected.task.status !== 'done' ? <button type="button" onClick={() => { rowProps.onComplete(selected.task.id); closeSelected(); }}>Done ↗</button> : null}
          {selected.task.status === 'active' ? <button type="button" onClick={() => { rowProps.onStop(selected.task.id); closeSelected(); }}>Stop Ⅱ</button> : selected.task.status !== 'done' && selected.task.time_role !== 'conditional' && selected.task.estimate_mins > 0 ? <button type="button" disabled={selected.anyActive} onClick={() => { rowProps.onStart(selected.task.id); closeSelected(); }}>Start ▶</button> : null}
          {selected.task.time_role !== 'conditional' ? <button type="button" onClick={() => { onCarry(selected.task.id); closeSelected(); }}>Carry →</button> : null}
          {selected.task.time_role !== 'conditional' && (selected.task.intended_time || selected.task.time_role) ? <button type="button" onClick={() => { onDismissMetadata(selected.task.id, 'time'); closeSelected(); }}>Clear incorrect time ×</button> : null}
          {selected.task.location_text || selected.task.lat != null || selected.task.lng != null ? <button type="button" onClick={() => { onDismissMetadata(selected.task.id, 'location'); closeSelected(); }}>Clear location ×</button> : null}
          {selected.task.job_id ? <button type="button" onClick={() => { onDismissMetadata(selected.task.id, 'job'); closeSelected(); }}>Clear job ×</button> : null}
          <button type="button" onClick={() => { rowProps.onOpenDetails(selected.task.id); closeSelected(); }}>Details ↗</button>
        </div>
      </aside>
    );
  };

  const renderRows = (rows: typeof rowProps.rows) => (
    <TodayFigureMarks
      rows={rows}
      renderInlineActions={renderItemActions}
      selectedTaskId={selectedTaskId}
      onToggleExpand={toggleSelectedTask}
      sortMode={rowProps.sortMode}
      orderedIds={rowProps.orderedIds}
      rowElsRef={rowProps.rowElsRef}
      dragRowStyle={rowProps.dragRowStyle}
      handleDragHandlePointerDown={rowProps.handleDragHandlePointerDown}
      handleDragHandlePointerMove={rowProps.handleDragHandlePointerMove}
      handleDragHandlePointerUp={rowProps.handleDragHandlePointerUp}
    />
  );

  return (
    <div className="today-day-object">
      <div
        className="experience-work-stream today-day-object__stream"
        data-email-drag-active={emailDragActive ? 'true' : undefined}
        aria-label="Today day figure"
        onDragEnter={isDesktop && onEmailDrop ? (e) => { if (Array.from(e.dataTransfer.types).some((t) => ['text/plain','text/html','text/uri-list'].includes(t))) { e.preventDefault(); setEmailDragActive(true); } } : undefined}
        onDragOver={isDesktop && onEmailDrop ? (e) => { if (Array.from(e.dataTransfer.types).some((t) => ['text/plain','text/html','text/uri-list'].includes(t))) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } } : undefined}
        onDragLeave={isDesktop && onEmailDrop ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEmailDragActive(false); } : undefined}
        onDrop={isDesktop && onEmailDrop ? (e) => { e.preventDefault(); setEmailDragActive(false); const parsed = parseDroppedEmail(e.dataTransfer); if (parsed) onEmailDrop(parsed); } : undefined}
      >
        {emailDragActive ? <div className="today-email-drop-hint" role="status">Add email to Today</div> : null}
        {taskLoadError ? <div className="empty-state"><div className="empty-state-title">Couldn't load your tasks.</div><div className="empty-state-sub">{taskLoadError}</div></div> : null}
        <div className="today-day-object__figure" role="group" aria-label="One continuous day figure">
          <TodayDayAllDayCommitments commitments={allDayCommitments} />
          <nav className="today-day-object__period-rail" aria-label="Day periods">
            {daySegments.filter((segment) => segment.id !== 'overnight').map((segment) => {
              const itemCount = segment.rows.length + segment.commitments.length;
              const focused = focusedSegment === segment.id;
              return (
                <button
                  key={segment.id}
                  type="button"
                  className="today-day-object__period-button"
                  data-period={segment.id}
                  aria-label={'Jump to ' + segment.label}
                  aria-pressed={focused}
                  onClick={() => setFocusedSegment((value) => value === segment.id ? null : segment.id)}
                >
                  <strong>{segment.label}</strong>
                  <span>{itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
                </button>
              );
            })}
          </nav>
          <div className="today-day-object__timeline" data-now-minute={nowMinute}>
            {daySegments.map((segment, index) => {
              const focused = focusedSegment === segment.id;
              return (
                <TodayDaySegment
                  key={segment.id}
                  segment={segment}
                  index={index}
                  peakSegmentLoad={peakSegmentLoad}
                  focused={focused}
                  subordinate={Boolean(focusedSegment && !focused)}
                  onToggleFocus={() => setFocusedSegment((value) => value === segment.id ? null : segment.id)}
                  renderRows={renderRows}
                />
              );
            })}
            <div className="today-day-object__now" style={{ top: `${(nowMinute / 1440) * 100}%` }} aria-label={`Now, ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}>
              <span>NOW</span><i />
            </div>
          </div>
          {dispositionSegments.length ? (
            <div className="today-day-object__overflow" aria-label="Work outside placed time">
              <div className="today-day-object__overflow-heading"><span>NOT PLACED IN THE DAY</span><span>{dispositionSegments.length.toString().padStart(2, '0')} regions</span></div>
              <div className="today-day-object__overflow-regions">
                {dispositionSegments.map((segment, index) => {
                  const focused = focusedSegment === segment.id;
                  return (
                    <TodayDaySegment
                      key={segment.id}
                      segment={segment}
                      index={daySegments.length + index}
                      peakSegmentLoad={peakSegmentLoad}
                      focused={focused}
                      subordinate={Boolean(focusedSegment && !focused)}
                      onToggleFocus={() => setFocusedSegment((value) => value === segment.id ? null : segment.id)}
                      renderRows={renderRows}
                    />
                  );
                })}
              </div>
            </div>
          ) : null}
          {focusedSegment ? <button type="button" className="today-day-object__return" onClick={() => setFocusedSegment(null)}>Show full day ↗</button> : null}
        </div>
        {onCapture ? (
          <button type="button" className="today-day-object__capture" onClick={onCapture} data-testid="today-capture-primary">
            <span aria-hidden="true">＋</span> Capture
          </button>
        ) : null}
      </div>
    </div>
  );
}
