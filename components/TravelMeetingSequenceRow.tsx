'use client';

import Link from 'next/link';
import { fmtMeetingWindow } from '@/lib/meetingUtils';

type Props = {
  id: string;
  title: string;
  startAt: string | null;
  durationMins: number;
  status: 'clear' | 'tight' | 'conflict' | 'unverifiable';
  slackMins: number | null;
  latestDepartureMins: number | null;
};

function clock(minutes: number): string {
  const value = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hour = Math.floor(value / 60);
  const minute = value % 60;
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')}${hour >= 12 ? 'p' : 'a'}`;
}

const STATUS_LABEL: Record<Props['status'], string> = {
  clear: 'Travel checked',
  tight: 'Tight arrival',
  conflict: 'Travel conflict',
  unverifiable: 'Route unverified',
};

export default function TravelMeetingSequenceRow({
  id, title, startAt, durationMins, status, slackMins, latestDepartureMins,
}: Props) {
  const timing = startAt ? fmtMeetingWindow(startAt, durationMins) : 'Time unavailable';
  const departure = latestDepartureMins === null ? null : `Leave by ${clock(latestDepartureMins)}`;
  const slack = slackMins === null ? null : slackMins < 0
    ? `${Math.abs(slackMins)}m late`
    : `${slackMins}m arrival margin`;

  return (
    <article className={`travel-sequence-meeting travel-sequence-meeting--${status}`} data-testid={`travel-meeting-${id}`}>
      <div className="travel-sequence-meeting__rail" aria-hidden="true"><span /></div>
      <div className="travel-sequence-meeting__body">
        <div className="travel-sequence-meeting__eyebrow">
          <span>Meeting</span>
          <span className={`travel-sequence-meeting__status travel-sequence-meeting__status--${status}`}>{STATUS_LABEL[status]}</span>
        </div>
        <Link href={`/meetings/${id}`} className="travel-sequence-meeting__title">{title}</Link>
        <div className="travel-sequence-meeting__meta mono">{timing}</div>
        {(departure || slack) ? (
          <div className="travel-sequence-meeting__evidence">
            {departure ? <span>{departure}</span> : null}
            {slack ? <span>{slack}</span> : null}
          </div>
        ) : status === 'unverifiable' ? (
          <p className="travel-sequence-meeting__note">The route into this meeting is not verified. No departure time is assumed.</p>
        ) : null}
      </div>
    </article>
  );
}
