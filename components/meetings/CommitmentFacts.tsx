'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Meeting, MeetingParticipant } from '@/lib/meetingTypes';
import type {
  CommitmentAction,
  CommitmentPlan,
} from '@/lib/meetings/commitmentDetail';
import {
  directionsHref,
  safeHttpUrl,
  telHref,
  type CommitmentDetails,
} from '@/lib/meetings/commitmentDetails';
import CommitmentActionButton from '@/components/meetings/CommitmentActionButton';
import MeetingTripPill from '@/components/MeetingTripPill';
import EventTripActions from '@/components/EventTripActions';
import { formatEventTravelLabel, type EventTravelSummary } from '@/lib/mobility/eventTravel';
import type { TripLinkInfo } from '@/lib/trips/matchTrip';

function Fact({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="commitment-fact">
      <dt className="commitment-fact__label">{label}</dt>
      <dd className="commitment-fact__value">
        <div className="commitment-fact__copy">{children}</div>
        {action ? <div className="commitment-fact__action">{action}</div> : null}
      </dd>
    </div>
  );
}

function Missing({ children, onEdit, action }: { children: ReactNode; onEdit: () => void; action: string }) {
  return (
    <div className="commitment-fact__missing">
      <span>{children}</span>
      <button type="button" className="commitment-inline-btn" onClick={onEdit}>{action}</button>
    </div>
  );
}

function PeopleList({ people }: { people: MeetingParticipant[] }) {
  if (people.length === 0) return null;
  return (
    <ul className="commitment-people" aria-label="People">
      {people.map((person) => (
        <li key={person.id} className="commitment-person">{person.name}</li>
      ))}
    </ul>
  );
}

/** The facts and direct actions that matter for this kind. */
export default function CommitmentFacts({
  meeting,
  plan,
  details,
  participants,
  jobName,
  jobHref,
  userId,
  trip,
  eventTravel = null,
  eventTravelTimeZone,
  sameDayStopCount = 0,
  onLinkTrip,
  onAction,
  onEdit,
  onPhoto,
}: {
  meeting: Meeting;
  plan: CommitmentPlan;
  details: CommitmentDetails;
  participants: MeetingParticipant[];
  jobName: string | null;
  jobHref: string | null;
  userId: string;
  trip?: TripLinkInfo | null;
  eventTravel?: EventTravelSummary | null;
  eventTravelTimeZone?: string;
  sameDayStopCount?: number;
  onLinkTrip?: (tripId: string | null) => Promise<boolean>;
  onAction: (action: CommitmentAction) => void;
  onEdit: () => void;
  onPhoto: () => void;
}) {
  const { kind } = plan;
  const joinUrl = safeHttpUrl(details.joinUrl);
  const phone = telHref(details.phone);
  const bookingUrl = safeHttpUrl(details.bookingUrl);
  const tripPlace = trip?.place?.trim() || trip?.name || '';
  const displayPlace = meeting.location_text?.trim() || tripPlace || '';
  const directions = directionsHref(displayPlace || meeting.location_text, meeting.lat, meeting.lng);
  const place = displayPlace;
  const travelLine = eventTravel ? formatEventTravelLabel(eventTravel, eventTravelTimeZone) : null;
  const linkedTripId = meeting.trip_id ?? null;
  const linkedTripName = linkedTripId && trip?.id === linkedTripId ? trip.name : null;
  const meetingStartMs = meeting.start_time ? Date.parse(meeting.start_time) : Number.NaN;
  const meetingStartAt = Number.isFinite(meetingStartMs) ? new Date(meetingStartMs).toISOString() : null;
  const meetingEndAt = meetingStartAt && meeting.duration_mins > 0
    ? new Date(meetingStartMs + meeting.duration_mins * 60000).toISOString()
    : null;
  const tripActions = onLinkTrip ? (
    <EventTripActions
      userId={userId}
      title={meeting.text || 'Event'}
      startAt={meetingStartAt}
      endAt={meetingEndAt}
      tripId={linkedTripId}
      tripName={linkedTripName}
      sameDayStopCount={sameDayStopCount}
      timeZone={eventTravelTimeZone}
      onLinkTrip={onLinkTrip}
    />
  ) : null;
  const travelFact = (includePlaceAndDirections = false) => (
    <Fact
      label="Travel"
      action={includePlaceAndDirections && directions ? (
        <span className="commitment-travel-directions">
          <CommitmentActionButton action={{ kind: 'link', label: 'Open directions', href: directions }} variant="quiet" onAction={onAction} />
        </span>
      ) : undefined}
    >
      {includePlaceAndDirections && place ? <span>{place}</span> : null}
      {travelLine ? <p className="commitment-prose commitment-travel-line">{travelLine}</p> : null}
      {!travelLine && place ? <span className="commitment-muted">Drive time is not available yet.</span> : null}
      <MeetingTripPill userId={userId} meetingStartIso={meeting.start_time} />
      {tripActions}
    </Fact>
  );
  const job = jobName ? (
    jobHref ? <Link className="commitment-link" href={jobHref}>{jobName}</Link> : <span>{jobName}</span>
  ) : (
    <Missing onEdit={onEdit} action="Link a job">No job linked.</Missing>
  );

  const peopleRow = (
    <Fact
      label={plan.peopleLabel}
      action={
        <button type="button" className="commitment-inline-btn" onClick={() => onAction({ kind: 'panel', label: 'Manage people', panel: 'people' })}>
          {participants.length ? 'Manage people' : 'Add people'}
        </button>
      }
    >
      {participants.length ? <PeopleList people={participants} /> : <span className="commitment-muted">No one added yet.</span>}
    </Fact>
  );

  const briefRow = (actionLabel: string) => (
    <Fact label={plan.agendaLabel}>
      {details.brief?.trim() ? (
        <p className="commitment-prose">{details.brief}</p>
      ) : (
        <Missing onEdit={onEdit} action={actionLabel}>Nothing written yet.</Missing>
      )}
    </Fact>
  );

  let body: ReactNode;

  if (kind === 'call') {
    body = (
      <>
        {peopleRow}
        {!joinUrl && !phone ? (
          <Fact label="Phone or link">
            <Missing onEdit={onEdit} action="Add call details">No number or link yet.</Missing>
          </Fact>
        ) : null}
        {phone ? (
          <Fact
            label="Phone"
            action={<CommitmentActionButton action={{ kind: 'link', label: 'Call', href: phone }} variant="quiet" onAction={onAction} />}
          >
            <span className="commitment-mono">{details.phone}</span>
          </Fact>
        ) : joinUrl ? (
          <Fact label="Phone"><Missing onEdit={onEdit} action="Add phone">No phone number.</Missing></Fact>
        ) : null}
        {joinUrl ? (
          <Fact
            label="Join link"
            action={<CommitmentActionButton action={{ kind: 'link', label: 'Join call', href: joinUrl }} variant="quiet" onAction={onAction} />}
          >
            <span className="commitment-url">{joinUrl}</span>
          </Fact>
        ) : phone ? (
          <Fact label="Join link"><Missing onEdit={onEdit} action="Add join link">No join link.</Missing></Fact>
        ) : null}
        {briefRow('Add agenda')}
      </>
    );
  } else if (kind === 'appointment' || kind === 'inspection') {
    const visitWord = kind === 'inspection' ? 'Site' : 'Where';
    body = (
      <>
        <Fact
          label={visitWord}
          action={
            directions ? (
              <CommitmentActionButton action={{ kind: 'link', label: 'Open directions', href: directions }} variant="quiet" onAction={onAction} />
            ) : undefined
          }
        >
          {place ? <span>{place}</span> : <Missing onEdit={onEdit} action={kind === 'inspection' ? 'Add site details' : 'Add location'}>No address yet.</Missing>}
        </Fact>
        <Fact label="Arrival window">
          {details.arrivalWindow?.trim() || <Missing onEdit={onEdit} action="Add arrival window">Not set.</Missing>}
        </Fact>
        <Fact label="Travel">
          {details.travelNote?.trim() ? <p className="commitment-prose">{details.travelNote}</p> : <Missing onEdit={onEdit} action="Add travel note">No travel note yet.</Missing>}
          {travelLine ? <p className="commitment-prose commitment-travel-line">{travelLine}</p> : null}
          <MeetingTripPill userId={userId} meetingStartIso={meeting.start_time} />
          {tripActions}
        </Fact>
        <Fact label="Access">
          {details.accessNote?.trim() ? <p className="commitment-prose">{details.accessNote}</p> : <Missing onEdit={onEdit} action="Add access note">Not set.</Missing>}
        </Fact>
        {briefRow(kind === 'inspection' ? 'Add inspection focus' : 'Add brief')}
        <Fact label="Job">{job}</Fact>
      </>
    );
  } else if (kind === 'booking') {
    body = (
      <>
        {trip ? (
          <Fact label="Trip">
            <Link className="commitment-link" href={`/travel/${trip.id}`}>{trip.name}</Link>
          </Fact>
        ) : null}
        <Fact label="Provider">
          {details.provider?.trim() || trip?.name?.trim() || <Missing onEdit={onEdit} action="Add provider">Not set.</Missing>}
        </Fact>
        <Fact
          label="Where"
          action={
            bookingUrl ? (
              <CommitmentActionButton action={{ kind: 'link', label: 'Open booking', href: bookingUrl }} variant="quiet" onAction={onAction} />
            ) : directions ? (
              <CommitmentActionButton action={{ kind: 'link', label: 'Open directions', href: directions }} variant="quiet" onAction={onAction} />
            ) : undefined
          }
        >
          {place ? <span>{place}</span> : <Missing onEdit={onEdit} action="Add location">No location yet.</Missing>}
        </Fact>
        <Fact
          label="Reference"
          action={
            details.reference ? (
              <button
                type="button"
                className="commitment-inline-btn"
                onClick={() => onAction({ kind: 'copy', label: 'Copy reference', value: details.reference ?? '' })}
              >
                Copy
              </button>
            ) : undefined
          }
        >
          {details.reference?.trim() ? <span className="commitment-mono">{details.reference}</span> : <Missing onEdit={onEdit} action="Add reference">No reference yet.</Missing>}
        </Fact>
        <Fact label="Cost">
          {details.cost?.trim() || <Missing onEdit={onEdit} action="Add cost">Not set.</Missing>}
        </Fact>
        {travelFact()}
        {briefRow('Add brief')}
      </>
    );
  } else if (kind === 'meeting') {
    body = (
      <>
        {place ? travelFact(true) : null}
        {peopleRow}
        {briefRow('Add agenda')}
        <Fact label="Job">{job}</Fact>
      </>
    );
  } else if (kind === 'event') {
    body = (
      <>
        <Fact
          label="Where"
          action={
            directions ? (
              <CommitmentActionButton action={{ kind: 'link', label: 'Open directions', href: directions }} variant="quiet" onAction={onAction} />
            ) : undefined
          }
        >
          {place ? <span>{place}</span> : <Missing onEdit={onEdit} action="Add place">No place yet.</Missing>}
        </Fact>
        {peopleRow}
        {place ? travelFact() : null}
        {briefRow('Add brief')}
        <Fact label="Job">{job}</Fact>
      </>
    );
  } else {
    body = (
      <>
        <Fact
          label="Where"
          action={
            directions ? (
              <CommitmentActionButton action={{ kind: 'link', label: 'Open directions', href: directions }} variant="quiet" onAction={onAction} />
            ) : undefined
          }
        >
          {place ? <span>{place}</span> : <Missing onEdit={onEdit} action="Add location">No place added.</Missing>}
        </Fact>
        {place ? travelFact() : null}
        <Fact label="Job">{job}</Fact>
        {briefRow('Add brief')}
      </>
    );
  }

  return (
    <section
      id="commitment-facts"
      className="commitment-block"
      aria-labelledby="commitment-facts-title"
      data-commitment-kind={kind}
    >
      <header className="commitment-section-head">
        <span className="commitment-kicker">{plan.kindBlockTitle}</span>
        <h2 id="commitment-facts-title">{plan.kindBlockTitle}</h2>
      </header>
      <dl className="commitment-facts">{body}</dl>
      {kind === 'appointment' || kind === 'inspection' ? (
        <div className="commitment-block__footer">
          <button type="button" className="commitment-btn commitment-btn--quiet" onClick={onPhoto}>Add photo</button>
        </div>
      ) : null}
    </section>
  );
}
