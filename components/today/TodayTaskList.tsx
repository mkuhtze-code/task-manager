'use client';

import type { ComponentProps } from 'react';
import { PostStopPrompt, type PostStopPromptState } from '@/components/PostStopPrompt';
import { TodayTaskRows } from '@/components/today/TodayTaskRows';
import { useState } from 'react';
import { parseDroppedEmail, type DroppedEmail } from '@/lib/capture/parseDroppedEmail';

type TodayTaskListProps = {
  taskLoadError: string | null;
  openCount: number;
  isDesktop: boolean;
  emptyTitle: string;
  emptySub: string;
  showRealityCheck: boolean;
  onRealityCheck: () => void;
  postStopPrompt: PostStopPromptState | null;
  postStopBusy: boolean;
  onPostStopDone: () => void;
  onPostStopStillGoing: () => void;
  scheduledCount: number;
  onOpenScheduled: () => void;
  rowProps: ComponentProps<typeof TodayTaskRows>;
  onEmailDrop?: (email: DroppedEmail) => void;
};

const DAY_SEGMENTS = [
  { id: 'morning', label: 'Morning', range: [6 * 60, 12 * 60] },
  { id: 'midday', label: 'Midday', range: [12 * 60, 15 * 60] },
  { id: 'afternoon', label: 'Afternoon', range: [15 * 60, 18 * 60] },
  { id: 'evening', label: 'Evening', range: [18 * 60, 24 * 60] },
] as const;

function taskMinute(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\\d{1,2}:\\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function TodayTaskList({
  taskLoadError,
  openCount,
  isDesktop,
  emptyTitle,
  emptySub,
  showRealityCheck,
  onRealityCheck,
  postStopPrompt,
  postStopBusy,
  onPostStopDone,
  onPostStopStillGoing,
  scheduledCount,
  onOpenScheduled,
  rowProps,
  onEmailDrop,
}: TodayTaskListProps) {
  const [emailDragActive, setEmailDragActive] = useState(false);
  const dayRows = DAY_SEGMENTS.map((segment) => ({
    ...segment,
    rows: rowProps.rows.filter((row) => {
      const minute = taskMinute(row.task.intended_time);
      return minute !== null && minute >= segment.range[0] && minute < segment.range[1];
    }),
  }));
  const unplacedRows = rowProps.rows.filter((row) => taskMinute(row.task.intended_time) === null);

  return (
    <div className={`task-list${!isDesktop ? " today-day-work-field" : ""}`}>
      {!isDesktop ? (
        <header className="experience-work-list-heading">
          <div className="experience-work-list-heading__identity">
            <h2 id="experience-work-heading">Work in the day</h2>
          </div>
          <p className="experience-work-list-heading__measure" aria-label={`${openCount} open tasks`}>
            <strong>{openCount}</strong>
            <span>{openCount === 1 ? "open task" : "open tasks"}</span>
          </p>
        </header>
      ) : null}
      {postStopPrompt && (
        <PostStopPrompt
          prompt={postStopPrompt}
          busy={postStopBusy}
          onDone={onPostStopDone}
          onStillGoing={onPostStopStillGoing}
        />
      )}

      <section
        className="experience-work-stream"
        data-email-drag-active={emailDragActive ? 'true' : undefined}
        aria-labelledby={isDesktop ? undefined : 'experience-work-heading'}
        aria-label={isDesktop ? 'Tasks for today' : undefined}
        onDragEnter={isDesktop && onEmailDrop ? (event) => { if (Array.from(event.dataTransfer.types).some((type) => ['text/plain', 'text/html', 'text/uri-list'].includes(type))) { event.preventDefault(); setEmailDragActive(true); } } : undefined}
        onDragOver={isDesktop && onEmailDrop ? (event) => { if (Array.from(event.dataTransfer.types).some((type) => ['text/plain', 'text/html', 'text/uri-list'].includes(type))) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } } : undefined}
        onDragLeave={isDesktop && onEmailDrop ? (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEmailDragActive(false); } : undefined}
        onDrop={isDesktop && onEmailDrop ? (event) => { event.preventDefault(); setEmailDragActive(false); const parsed = parseDroppedEmail(event.dataTransfer); if (parsed) onEmailDrop(parsed); } : undefined}
      >
      {emailDragActive ? <div className="today-email-drop-hint" role="status">Add email to Today</div> : null}
      {taskLoadError ? (
        <div className="empty-state">
          <div className="empty-state-title">Couldn't load your tasks.</div>
          <div className="empty-state-sub">{taskLoadError}</div>
        </div>
      ) : (
        rowProps.rows.length === 0 && (
          <div className="empty-state">
            <div className="empty-state-title">{emptyTitle}</div>
            <div className="empty-state-sub">{emptySub}</div>
            <div className="empty-state-actions">
              {showRealityCheck ? (
                <button type="button" className="btn-text" onClick={onRealityCheck}>
                  Reality check
                </button>
              ) : null}
            </div>
          </div>
        )
      )}

      {!isDesktop ? (
        <div className="today-day-work-field__segments" aria-label="Work within the day">
          {dayRows.map((segment, index) => (
            <section className="today-day-work-segment" key={segment.id} aria-label={segment.label}>
              <header className="today-day-work-segment__heading">
                <span className="today-day-work-segment__number">0{index + 1}</span>
                <h3>{segment.label}</h3>
                <span className="today-day-work-segment__count">{segment.rows.length}</span>
              </header>
              {segment.rows.length ? <TodayTaskRows {...rowProps} rows={segment.rows} /> : <p className="today-day-work-segment__empty">Open capacity</p>}
            </section>
          ))}
          {unplacedRows.length ? (
            <section className="today-day-work-segment today-day-work-segment--flexible" aria-label="Flexible timing">
              <header className="today-day-work-segment__heading">
                <span className="today-day-work-segment__number">↔</span>
                <h3>Flexible</h3>
                <span className="today-day-work-segment__count">{unplacedRows.length}</span>
              </header>
              <TodayTaskRows {...rowProps} rows={unplacedRows} />
            </section>
          ) : null}
        </div>
      ) : <TodayTaskRows {...rowProps} />}
      </section>

      {scheduledCount > 0 && (
        <div className="scheduled-link-row">
          <button className="btn-text" onClick={onOpenScheduled}>
            {scheduledCount} scheduled for later
          </button>
        </div>
      )}
    </div>
  );
}
