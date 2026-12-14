'use client';

import ObjectRow from '@/components/instrument/ObjectRow';
import type { Meeting } from '@/lib/meetingTypes';
import type { MeetingPhase } from '@/lib/meetings/meetingSurface';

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
};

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
}: MeetingObjectLinkProps) {
  // A past record stays past, even when it still has open actions. The
  // pressure only shapes the state before the day is over.
  const stateLabel = phase
    ? phase === 'live'
      ? 'live'
      : phase === 'past'
        ? 'past'
        : pressure === 'soon'
          ? 'soon'
          : 'upcoming'
    : pressure === 'now'
      ? 'live'
      : pressure === 'soon'
        ? 'soon'
        : pressure === 'done'
          ? 'past'
          : 'upcoming';
  const kindLabel = meeting.kind && meeting.kind !== 'meeting' ? meeting.kind.replace('_', ' ') : null;
  const accessibleState = closeReason
    ? ', ' + closeReason
    : openActionCount > 0
      ? ', ' + openActionCount + ' open action' + (openActionCount === 1 ? '' : 's')
      : hasNotes || hasSummary ? ', captured' : '';

  return (
    <ObjectRow
      href={'/meetings/' + meeting.id}
      ariaLabel={meeting.text + ', ' + stateLabel + ', ' + timeWindow + accessibleState}
      className={'meeting-row surface-object pressure-' + pressure}
      objectType="meeting"
      entityId={meeting.id}
      state={stateLabel}
      leading={<span className="meeting-row__marker" aria-hidden="true" />}
      identity={meeting.text}
      glance={<span title={relativeLine || timeWindow}>{[relativeLine || timeWindow, closeReason ?? (openActionCount > 0 ? openActionCount + ' open' : null)].filter(Boolean).join(' · ')}</span>}
      context={[jobName, meeting.location_text].filter(Boolean).join(' · ') || null}
      trailing={<span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{kindLabel ? <span className="meeting-source-tag">{kindLabel}</span> : null}{meeting.source === 'outlook' ? <span className="meeting-source-tag" title="Outlook calendar" aria-label="From Outlook">Outlook</span> : null}</span>}
    />
  );
}
