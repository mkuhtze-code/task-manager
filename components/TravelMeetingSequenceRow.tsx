'use client';

import DesktopContextLink from '@/components/DesktopContextLink';
import { MapPinIcon } from '@/components/icons';

type Props = {
  id: string;
  title: string;
  startAt: string | null;
  startTimeLocal: string | null;
  durationMins: number;
  status: 'clear' | 'tight' | 'conflict' | 'unverifiable';
  slackMins: number | null;
  latestDepartureMins: number | null;
  locationText?: string | null;
  mapsUrl?: string | null;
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
  id, title, startAt, startTimeLocal, durationMins, status, slackMins, latestDepartureMins,
  locationText = null, mapsUrl = null,
}: Props) {
  const startMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
  const timing = startMinutes === null || !Number.isFinite(startMinutes)
    ? startAt ? 'Time unavailable in workspace timezone' : 'Time unavailable'
    : `${clock(startMinutes)}–${clock(startMinutes + durationMins)} · ${durationMins}m`;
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
        <DesktopContextLink href={`/meetings/${id}`} className="travel-sequence-meeting__title">{title}</DesktopContextLink>
        <div className="travel-sequence-meeting__meta mono">{timing}</div>
        {locationText ? (
          <div className="travel-sequence-meeting__place">
            <MapPinIcon size={12} />
            <span>{locationText}</span>
          </div>
        ) : null}
        {(departure || slack) ? (
          <div className="travel-sequence-meeting__evidence">
            {departure ? <span>{departure}</span> : null}
            {slack ? <span>{slack}</span> : null}
          </div>
        ) : status === 'unverifiable' ? (
          <p className="travel-sequence-meeting__note">The route into this meeting is not verified. No departure time is assumed.</p>
        ) : null}
        {mapsUrl ? (
          <a
            className="travel-sequence-meeting__map"
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open directions to ${title} in Maps`}
          >
            Maps ↗
          </a>
        ) : null}
      </div>
    </article>
  );
}
