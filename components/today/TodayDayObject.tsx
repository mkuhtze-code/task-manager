'use client';

import { useEffect, useRef, useState } from 'react';
import { use3DTilt } from '@/lib/ui/motion';

import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';
import type { TodayFigureMarksProps } from '@/components/today/TodayFigureMarks';
import { readDroppedEmail, type DroppedEmail } from '@/lib/capture/parseDroppedEmail';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import type { EventTravelSummary } from '@/lib/mobility/eventTravel';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import type { Task } from '@/lib/taskTypes';
import type { NextOrderActionResult, NextWorkProjection } from '@/lib/nextTaskRules';
import type { TaskWaitStatus } from '@/lib/intelligence/waitingOn';


const isInternalTaskDrag = (types: readonly string[]) => types.includes('application/x-dokkit-task');
const acceptsDroppedEmail = (types: readonly string[]) =>
  !isInternalTaskDrag(types) && types.some((type) =>
    ['text/plain', 'text/html', 'text/uri-list', 'message/rfc822', 'application/vnd.ms-outlook', 'Files'].includes(type)
  );

type TodayDayObjectProps = {
  taskLoadError: string | null;
  overloaded?: boolean;
  outsideWorkHours?: boolean;
  isDesktop: boolean;
  landscape?: boolean;
  rowProps: TodayFigureMarksProps & {
    driveFromBaseMins: number;
    baseDriveKnown: boolean;
    verifiedRouteLegIds: string[];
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
    onAcceptPushed?: (taskId: string) => void | Promise<void>;
    onDeclinePushed?: (taskId: string) => void | Promise<void>;
  };
  focusTaskId?: string | null;
  commitments?: DayObjectCommitment[];
  eventTravel?: Record<string, EventTravelSummary>;
  eventTravelTimeZone?: string | null;
  liveDayPlan?: LiveDayPlan;
  nextWork?: NextWorkProjection | null;
  taskWaits?: Record<string, TaskWaitStatus>;
  onNotThisOne?: (taskId: string) => Promise<NextOrderActionResult>;
  onMoveTaskRank?: (taskId: string, direction: 'earlier' | 'later') => Promise<NextOrderActionResult>;
  onEmailDrop?: (email: DroppedEmail) => void;
  onMoveTaskPeriod?: (taskId: string, period: 'morning' | 'midday' | 'afternoon' | 'evening') => Promise<boolean>;
  onEditCommitment?: (meetingId: string) => void;
  onCapture?: (origin: { x: number; y: number }) => void;
  captureOpen?: boolean;
  isLoading?: boolean;
  onCarry: (taskId: string) => void;
  onDismissMetadata: (taskId: string, field: 'time' | 'location' | 'job') => void;
};

export function TodayDayObject({
  taskLoadError,
  overloaded = false,
  outsideWorkHours = false,
  isDesktop,
  landscape = false,
  rowProps,
  commitments = [],
  liveDayPlan,
  nextWork,
  taskWaits,
  onNotThisOne,
  onMoveTaskRank,
  onEmailDrop,
  onMoveTaskPeriod,
  onEditCommitment,
  onCapture,
  captureOpen,
  isLoading,
  onCarry,
  onDismissMetadata,
  focusTaskId = null,
  eventTravel,
  eventTravelTimeZone,
}: TodayDayObjectProps) {
  const [emailDragActive, setEmailDragActive] = useState(false);
  const dragDepth = useRef(0);
  const onEmailDropRef = useRef(onEmailDrop);
  useEffect(() => { onEmailDropRef.current = onEmailDrop; }, [onEmailDrop]);

  useEffect(() => {
    if (!isDesktop) return;
    const handleEnter = (event: DragEvent) => {
      if (!event.dataTransfer || !acceptsDroppedEmail(Array.from(event.dataTransfer.types))) return;
      event.preventDefault();
      dragDepth.current += 1;
      setEmailDragActive(true);
    };
    const handleOver = (event: DragEvent) => {
      if (!event.dataTransfer || !acceptsDroppedEmail(Array.from(event.dataTransfer.types))) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    };
    const handleLeave = (event: DragEvent) => {
      if (!event.dataTransfer || !acceptsDroppedEmail(Array.from(event.dataTransfer.types))) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0 && !event.relatedTarget) setEmailDragActive(false);
    };
    const handleDrop = (event: DragEvent) => {
      if (!event.dataTransfer || !acceptsDroppedEmail(Array.from(event.dataTransfer.types))) return;
      event.preventDefault();
      event.stopPropagation();
      dragDepth.current = 0;
      setEmailDragActive(false);
      void readDroppedEmail(event.dataTransfer).then((parsed) => {
        if (parsed) onEmailDropRef.current?.(parsed);
      });
    };
    document.addEventListener('dragenter', handleEnter);
    document.addEventListener('dragover', handleOver);
    document.addEventListener('dragleave', handleLeave);
    document.addEventListener('drop', handleDrop);
    return () => {
      document.removeEventListener('dragenter', handleEnter);
      document.removeEventListener('dragover', handleOver);
      document.removeEventListener('dragleave', handleLeave);
      document.removeEventListener('drop', handleDrop);
      dragDepth.current = 0;
    };
  }, [isDesktop]);
  const tiltHandlers = use3DTilt();

  return (
    <div className="today-day-object today-day-object--period-board motion-tilt3d" {...tiltHandlers}>
      {isDesktop && onEmailDrop ? (
        <div className="today-email-drop-prompt" data-testid="today-email-drop-prompt">
          <span aria-hidden="true">↳</span>
          <strong>Drop email to add to Dokkit</strong>
          <small>Outlook .msg / .eml files, mail links or copied email text</small>
        </div>
      ) : null}
      <div
        className="today-day-object__stream"
        data-email-drag-active={emailDragActive ? 'true' : undefined}
        onDragEnter={isDesktop && onEmailDrop ? event => { if (acceptsDroppedEmail(Array.from(event.dataTransfer.types))) { event.preventDefault(); setEmailDragActive(true); } } : undefined}
        onDragOver={isDesktop && onEmailDrop ? event => { if (acceptsDroppedEmail(Array.from(event.dataTransfer.types))) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } } : undefined}
        onDragLeave={isDesktop && onEmailDrop ? event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEmailDragActive(false); } : undefined}
        onDrop={isDesktop && onEmailDrop ? event => { if (isInternalTaskDrag(Array.from(event.dataTransfer.types))) { event.stopPropagation(); return; } event.preventDefault(); event.stopPropagation(); dragDepth.current = 0; setEmailDragActive(false); void readDroppedEmail(event.dataTransfer).then(parsed => { if (parsed) onEmailDropRef.current?.(parsed); }); } : undefined}
      >
        {emailDragActive ? <div className="today-email-drop-veil" role="status"><span className="today-email-drop-veil__mark">+</span><strong>Add to Dokkit</strong><span>Release to interpret the email and review what belongs in your day</span></div> : null}
        <TodayPeriodBoard
          taskLoadError={taskLoadError}
          overloaded={overloaded}
          outsideWorkHours={outsideWorkHours}
          isDesktop={isDesktop}
          landscape={landscape}
          rowProps={rowProps}
          commitments={commitments}
          eventTravel={eventTravel}
          eventTravelTimeZone={eventTravelTimeZone}
          liveDayPlan={liveDayPlan}
          nextWork={nextWork}
          taskWaits={taskWaits}
          onNotThisOne={onNotThisOne}
          onMoveTaskRank={onMoveTaskRank}
          onMoveTaskPeriod={onMoveTaskPeriod}
          onEditCommitment={onEditCommitment}
          onCapture={onCapture}
          captureOpen={captureOpen}
          isLoading={isLoading}
          onCarry={onCarry}
          onDismissMetadata={onDismissMetadata}
          focusTaskId={focusTaskId}
        />
      </div>
    </div>
  );
}
