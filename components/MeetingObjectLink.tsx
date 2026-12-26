'use client';

import { useEffect, useRef, useState } from 'react';
import ObjectRow from '@/components/instrument/ObjectRow';
import QuickActions from '@/components/QuickActions';
import TeamActionSheet from '@/components/teams/TeamActionSheet';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import { LONG_PRESS_MS } from '@/lib/gestures/swipe';
import type { Meeting } from '@/lib/meetingTypes';
import type { MeetingPhase } from '@/lib/meetings/meetingSurface';
import MeetingKindIcon, { normalizeMeetingKind } from '@/components/meetings/MeetingKindIcon';

type MeetingPressure = 'now' | 'soon' | 'done' | 'later' | 'open';

type MeetingObjectLinkProps = {
  meeting: Meeting;
  jobName: string | null;
  pressure: MeetingPressure;
  /** Where the record sits in the day. It wins over pressure for the state. */
  phase?: MeetingPhase | null;
  openActionCount: number;
  /** Why a past record is still in To close; shown in place of the count. */
  closeReason?: string | null;
  timeWindow: string;
  relativeLine?: string | null;
  hasNotes?: boolean;
  hasSummary?: boolean;
  /** Landscape two-pane mode: click selects in place instead of navigating. */
  onSelect?: (meeting: Meeting) => void;
  selected?: boolean;
};

type RowPill = { label: string; tone: 'now' | 'open' | 'done' };

export default function MeetingObjectLink({
  meeting,
  jobName,
  pressure,
  phase = null,
  openActionCount,
  closeReason = null,
  timeWindow,
  relativeLine,
  hasNotes = false,
  hasSummary = false,
  onSelect,
  selected = false,
}: MeetingObjectLinkProps) {
  const [quickOpen, setQuickOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const { managedTeams } = useTeamsNav();
  const canGiveTeamWork = managedTeams.length > 0;
  const holdTimerRef = useRef<number | null>(null);
  const gestureRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null);
  const suppressClickRef = useRef(false);
  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };
  useEffect(() => clearHold, []);
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    clearHold();
    gestureRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      gestureRef.current = null;
      suppressClickRef.current = true;
      setQuickOpen(true);
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 600);
      holdTimerRef.current = null;
    }, LONG_PRESS_MS);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 10) {
      clearHold();
      gestureRef.current = null;
    }
  };
  const onPointerEnd = () => {
    clearHold();
    gestureRef.current = null;
  };

  // A past record stays past, whatever is still open. Pressure shapes the
  // state only before the day is over.
  const pressureState =
    pressure === 'now' ? 'live' :
    pressure === 'soon' ? 'soon' :
    pressure === 'done' ? 'past' : 'upcoming';
  const stateLabel = phase === 'past' ? 'past' : pressureState;
  const kindLabels: Record<string, string> = {
    appointment: 'Appointment',
    meeting: 'Meeting',
    call: 'Call',
    inspection: 'Inspection',
    event: 'Event',
    booking: 'Booking',
    other: 'Other',
  };
  const kindKey = normalizeMeetingKind(meeting.kind);
  const kindAllLabel = kindLabels[kindKey] ?? 'Meeting';
  const kindLabel = meeting.kind && meeting.kind !== 'meeting' ? (kindLabels[meeting.kind] ?? 'Other') : null;
  const displayTitle = meeting.text || 'Unnamed meeting';
  const whenLine = relativeLine || timeWindow;

  // Status reads at a glance: happening now, done, or still open.
  const pills: RowPill[] = [];
  if (phase === 'live') pills.push({ label: 'Now', tone: 'now' });
  if (meeting.status === 'completed') pills.push({ label: 'Done', tone: 'done' });
  else if (meeting.status === 'no_show') pills.push({ label: 'No show', tone: 'done' });
  else if (closeReason === 'Not marked done') pills.push({ label: 'Not marked done', tone: 'open' });
  if (openActionCount > 0) {
    const openLabel =
      closeReason && /open action/.test(closeReason) ? closeReason : `${openActionCount} open`;
    pills.push({ label: openLabel, tone: 'open' });
  }

  const accessibleState = closeReason
    ? ', ' + closeReason
    : openActionCount > 0
      ? ', ' + openActionCount + ' open action' + (openActionCount === 1 ? '' : 's')
      : hasNotes || hasSummary ? ', captured' : '';

  return (
    <div
      className={`job-row-gesture${selected ? ' is-landscape-selected' : ''}`}
      aria-current={selected ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onContextMenu={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (!suppressClickRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressClickRef.current = false;
      }}
    >
      <ObjectRow
        href={'/meetings/' + meeting.id}
        onClick={onSelect ? (event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onSelect(meeting);
        } : undefined}
        ariaLabel={displayTitle + ', ' + kindAllLabel + ', ' + stateLabel + ', ' + timeWindow + accessibleState}
        walkthrough="meeting-row"
        className={'meeting-row surface-object pressure-' + pressure}
        objectType="meeting"
        entityId={meeting.id}
        state={stateLabel}
        leading={
          <span className="meeting-row__marker" data-kind={kindKey} aria-hidden="true">
            <MeetingKindIcon kind={kindKey} size={17} />
          </span>
        }
        identity={displayTitle}
        glance={
          <>
            <span className="meeting-row__when">{whenLine}</span>
            {pills.map((pill) => (
              <span
                key={pill.label}
                className={`meeting-row__pill meeting-row__pill--${pill.tone}`}
                data-tone={pill.tone}
              >
                {pill.label}
              </span>
            ))}
          </>
        }
        context={[jobName, meeting.location_text].filter(Boolean).join(' · ') || null}
        trailing={
          kindLabel || meeting.source === 'outlook' ? (
            <span className="meeting-row__trailing-tags">
              {kindLabel ? <span className="meeting-source-tag">{kindLabel}</span> : null}
              {meeting.source === 'outlook' ? (
                <span className="meeting-source-tag" title="Outlook calendar" aria-label="From Outlook">Outlook</span>
              ) : null}
            </span>
          ) : null
        }
      />
      {quickOpen && typeof document !== 'undefined' ? (
        <QuickActions
          title={displayTitle}
          eyebrow="MEETING QUICK ACTIONS"
          actions={[
            {
              label: 'Open meeting',
              href: '/meetings/' + meeting.id,
              primary: true,
              testId: 'quick-action-open-meeting',
            },
            ...(canGiveTeamWork
              ? [
                  {
                    label: 'Give meeting to a teammate',
                    testId: 'quick-action-team',
                    onSelect: () => {
                      setQuickOpen(false);
                      setTeamOpen(true);
                    },
                  },
                ]
              : []),
          ]}
          onClose={() => setQuickOpen(false)}
        />
      ) : null}
      {teamOpen && typeof document !== 'undefined' ? (
        <TeamActionSheet
          item={{ kind: 'meeting', id: meeting.id, title: displayTitle }}
          onClose={() => setTeamOpen(false)}
        />
      ) : null}
    </div>
  );
}
