'use client';

import ObjectRow from '@/components/instrument/ObjectRow';
import type { Meeting } from '@/lib/meetingTypes';

type MeetingPressure = 'now' | 'soon' | 'done' | 'later' | 'open';

type MeetingObjectLinkProps = {
  meeting: Meeting;
  jobName: string | null;
  pressure: MeetingPressure;
  openActionCount: number;
  timeWindow: string;
  relativeLine?: string | null;
  hasNotes?: boolean;
  hasSummary?: boolean;
};

export default function MeetingObjectLink({
  meeting,
  jobName,
  pressure,
  openActionCount,
  timeWindow,
  relativeLine,
  hasNotes = false,
  hasSummary = false,
}: MeetingObjectLinkProps) {
  const stateLabel =
    pressure === 'now' ? 'live' :
    pressure === 'soon' ? 'soon' :
    pressure === 'done' ? 'past' : 'upcoming';
  const kindLabel = meeting.kind && meeting.kind !== 'meeting' ? meeting.kind.replace('_', ' ') : null;
  const accessibleState = openActionCount > 0
    ? ', ' + openActionCount + ' open actions'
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
      glance={<span title={relativeLine || timeWindow}>{[relativeLine || timeWindow, openActionCount > 0 ? openActionCount + ' open' : null].filter(Boolean).join(' · ')}</span>}
      context={[jobName, meeting.location_text].filter(Boolean).join(' · ') || null}
      trailing={<span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{kindLabel ? <span className="meeting-source-tag">{kindLabel}</span> : null}{meeting.source === 'outlook' ? <span className="meeting-source-tag" title="Outlook calendar" aria-label="From Outlook">Outlook</span> : null}</span>}
    />
  );
}
