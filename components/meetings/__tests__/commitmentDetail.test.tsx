// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  Meeting,
  MeetingAction,
  MeetingDecision,
  MeetingMedia,
  MeetingObservation,
  MeetingParticipant,
  CommitmentKind,
} from '@/lib/meetingTypes';
import { buildCommitmentPlan } from '@/lib/meetings/commitmentDetail';
import { readCommitmentDetails, type CommitmentDetails } from '@/lib/meetings/commitmentDetails';
import MeetingRecordHero from '@/components/meetings/MeetingRecordHero';
import CommitmentFacts from '@/components/meetings/CommitmentFacts';
import CommitmentOutcomes from '@/components/meetings/CommitmentOutcomes';
import CommitmentRecordPanel from '@/components/meetings/CommitmentRecordPanel';
import MeetingEditSheet from '@/components/meetings/MeetingEditSheet';
import MeetingObservationTile from '@/components/MeetingObservationTile';

vi.mock('@/components/MeetingTripPill', () => ({
  default: () => <span data-testid="trip-pill" />,
}));

afterEach(() => cleanup());

const NOW = new Date('2026-03-02T09:00:00.000Z');
const START = '2026-03-02T09:30:00.000Z';

const baseMeeting: Meeting = {
  id: 'meeting-1',
  user_id: 'user-1',
  text: 'Survey with the Bramble builder',
  duration_mins: 30,
  start_time: START,
  source: 'manual',
  created_at: '2026-03-01T09:00:00.000Z',
  job_id: 'job-1',
  location_text: 'Bramble Close, Bath',
  lat: 51.3811,
  lng: -2.359,
  notes: null,
  summary: null,
  kind: 'meeting',
  status: 'scheduled',
  details: {},
  updated_at: '2026-03-01T09:00:00.000Z',
};

function makePlan(
  kind: CommitmentKind,
  options: {
    details?: CommitmentDetails;
    status?: Meeting['status'];
    startTime?: string | null;
    locationText?: string | null;
    lat?: number | null;
    lng?: number | null;
    participantCount?: number;
  } = {},
) {
  const details = options.details ?? {};
  return buildCommitmentPlan({
    kind,
    status: options.status ?? 'scheduled',
    startTime: options.startTime === undefined ? START : options.startTime,
    durationMins: 30,
    now: NOW,
    details,
    locationText: options.locationText === undefined ? 'Bramble Close, Bath' : options.locationText,
    lat: options.lat === undefined ? 51.3811 : options.lat,
    lng: options.lng === undefined ? -2.359 : options.lng,
    participantCount: options.participantCount ?? 0,
  });
}

const person = (id: string, name: string): MeetingParticipant => ({
  id,
  user_id: 'user-1',
  meeting_id: 'meeting-1',
  name,
  created_at: '2026-03-01T09:00:00.000Z',
});

const observation = (id: string, text: string, createdAt = '2026-03-02T09:01:00.000Z'): MeetingObservation => ({
  id,
  user_id: 'user-1',
  meeting_id: 'meeting-1',
  text,
  captured_at: createdAt,
  created_at: createdAt,
});

const decision = (id: string, text: string, createdAt = '2026-03-02T09:02:00.000Z'): MeetingDecision => ({
  id,
  user_id: 'user-1',
  meeting_id: 'meeting-1',
  text,
  created_at: createdAt,
});

const action = (id: string, text: string, taskId: string | null = null, createdAt = '2026-03-02T09:03:00.000Z'): MeetingAction => ({
  id,
  user_id: 'user-1',
  meeting_id: 'meeting-1',
  text,
  task_id: taskId,
  created_at: createdAt,
});

const media: MeetingMedia[] = [];

describe('MeetingRecordHero — the Brief', () => {
  it('shows the kind, state, title, facts and next step for a call', () => {
    const details: CommitmentDetails = {
      brief: 'Confirm the oak worktop lead time.',
      phone: '+44 7700 900123',
      joinUrl: 'https://meet.example.com/room',
    };
    const plan = makePlan('call', { details, participantCount: 1, locationText: null, lat: null, lng: null });
    const onAction = vi.fn();
    const onEdit = vi.fn();
    const { container } = render(
      <MeetingRecordHero
        title="Supplier call — oak worktops"
        plan={plan}
        windowLabel="9:30–10:00"
        locationText={null}
        jobName="Ashworth kitchen refit"
        participants={[person('p1', 'Jamie')]}
        details={details}
        onAction={onAction}
        onEdit={onEdit}
      />,
    );

    const brief = container.querySelector('#meeting-brief');
    expect(brief?.getAttribute('aria-label')).toBe('Call brief');
    expect(brief?.textContent).toContain('Call');
    expect(brief?.textContent).toContain('In 30 min');
    expect(brief?.textContent).toContain('Supplier call — oak worktops');
    expect(brief?.textContent).toContain('9:30–10:00');
    expect(brief?.textContent).toContain('Jamie');
    expect(brief?.textContent).toContain('Call details are ready.');

    const join = screen.getByRole('link', { name: 'Join call' });
    expect(join.getAttribute('href')).toBe('https://meet.example.com/room');
    expect(join.getAttribute('target')).toBe('_blank');
    expect(join.getAttribute('rel')).toContain('noopener');

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('carries a tentative tag and confirm action', () => {
    const plan = makePlan('meeting', { status: 'tentative', participantCount: 1 });
    render(
      <MeetingRecordHero
        title="Tentative survey"
        plan={plan}
        windowLabel="9:30–10:00"
        locationText="Bramble Close, Bath"
        jobName={null}
        participants={[person('p1', 'Sam')]}
        details={{ brief: 'Walk the bathroom.' }}
        onAction={() => {}}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByText('Tentative')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm time' })).toBeTruthy();
  });

  it('shows booking provider and cost in the Brief facts', () => {
    const details: CommitmentDetails = {
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
    };
    const plan = makePlan('booking', { details, locationText: 'Lower Bristol Road' });
    const { container } = render(
      <MeetingRecordHero
        title="Van service"
        plan={plan}
        windowLabel="10:00–12:00"
        locationText="Lower Bristol Road"
        jobName={null}
        participants={[]}
        details={details}
        onAction={() => {}}
        onEdit={() => {}}
      />,
    );
    expect(container.textContent).toContain('Provider');
    expect(container.textContent).toContain('Bath Van Centre');
    expect(container.textContent).toContain('Cost');
    expect(container.textContent).toContain('£240');
    expect(screen.getByRole('link', { name: 'Open booking' }).getAttribute('href')).toBe(
      'https://book.example.com/bvc-48217',
    );
  });
});

describe('CommitmentFacts', () => {
  it('shows call facts with tel and join links and opens people management', () => {
    const details: CommitmentDetails = {
      phone: '+44 7700 900123',
      joinUrl: 'https://meet.example.com/room',
      brief: 'Confirm the lead time.',
    };
    const plan = makePlan('call', { details, participantCount: 1, locationText: null, lat: null, lng: null });
    const onAction = vi.fn();
    const onEdit = vi.fn();
    const onPhoto = vi.fn();
    const { container } = render(
      <CommitmentFacts
        meeting={{ ...baseMeeting, kind: 'call', details }}
        plan={plan}
        details={details}
        participants={[person('p1', 'Jamie')]}
        jobName="Ashworth kitchen refit"
        jobHref="/jobs/job-1"
        userId="user-1"
        onAction={onAction}
        onEdit={onEdit}
        onPhoto={onPhoto}
      />,
    );

    expect(container.textContent).toContain('On the call');
    expect(container.textContent).toContain('Jamie');
    expect(container.textContent).toContain('Agenda');
    expect(screen.getByRole('link', { name: 'Call' }).getAttribute('href')).toBe('tel:+447700900123');
    expect(screen.getByRole('link', { name: 'Join call' }).getAttribute('href')).toBe(
      'https://meet.example.com/room',
    );
    expect(screen.queryByRole('link', { name: 'Open directions' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Manage people' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'panel', label: 'Manage people', panel: 'people' });
    expect(onEdit).not.toHaveBeenCalled();
    expect(onPhoto).not.toHaveBeenCalled();
  });

  it('shows visit facts, directions, job link and Add photo for an appointment', () => {
    const details: CommitmentDetails = {
      brief: 'Ask about the crown.',
      arrivalWindow: '09:20–09:30',
      travelNote: 'Leave by 08:55.',
      accessNote: 'Ring the first-floor bell.',
    };
    const plan = makePlan('appointment', { details });
    const onPhoto = vi.fn();
    const onAction = vi.fn();
    render(
      <CommitmentFacts
        meeting={{ ...baseMeeting, kind: 'appointment', details }}
        plan={plan}
        details={details}
        participants={[]}
        jobName="Bramble Close bathroom"
        jobHref="/jobs/job-1"
        userId="user-1"
        onAction={onAction}
        onEdit={() => {}}
        onPhoto={onPhoto}
      />,
    );

    expect(screen.getByRole('link', { name: 'Bramble Close bathroom' }).getAttribute('href')).toBe('/jobs/job-1');
    expect(screen.getByRole('link', { name: 'Open directions' }).getAttribute('href')).toContain(
      'destination=51.3811%2C-2.359',
    );
    expect(screen.getByText('09:20–09:30')).toBeTruthy();
    expect(screen.getByText('Leave by 08:55.')).toBeTruthy();
    expect(screen.getByText('Ring the first-floor bell.')).toBeTruthy();
    expect(screen.getByText('Ask about the crown.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add photo' }));
    expect(onPhoto).toHaveBeenCalledTimes(1);
  });

  it('offers edit actions for missing booking facts and copy for a reference', () => {
    const details: CommitmentDetails = {
      reference: 'BVC-48217',
      bookingUrl: 'https://book.example.com/bvc-48217',
    };
    const plan = makePlan('booking', { details });
    const onAction = vi.fn();
    const onEdit = vi.fn();
    render(
      <CommitmentFacts
        meeting={{ ...baseMeeting, kind: 'booking', details }}
        plan={plan}
        details={details}
        participants={[]}
        jobName={null}
        jobHref={null}
        userId="user-1"
        onAction={onAction}
        onEdit={onEdit}
        onPhoto={() => {}}
      />,
    );

    expect(screen.getByRole('link', { name: 'Open booking' }).getAttribute('href')).toBe(
      'https://book.example.com/bvc-48217',
    );
    expect(screen.getByText('BVC-48217')).toBeTruthy();
    expect(screen.getAllByText('Not set.').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'copy', label: 'Copy reference', value: 'BVC-48217' });

    const addProvider = screen.getByRole('button', { name: 'Add provider' });
    fireEvent.click(addProvider);
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('shows the linked trip link and trip place for a booking', () => {
    const details: CommitmentDetails = {};
    const plan = makePlan('booking', { details, locationText: null });
    render(
      <CommitmentFacts
        meeting={{ ...baseMeeting, kind: 'booking', details, location_text: null }}
        plan={plan}
        details={details}
        participants={[]}
        jobName={null}
        jobHref={null}
        userId="user-1"
        trip={{ id: 'trip-fiji', name: 'Fiji', place: 'Sofitel Fiji' }}
        onAction={() => {}}
        onEdit={() => {}}
        onPhoto={() => {}}
      />,
    );
    expect(screen.getByRole('link', { name: 'Fiji' }).getAttribute('href')).toBe('/travel/trip-fiji');
    expect(screen.getByText('Sofitel Fiji')).toBeTruthy();
    expect(screen.queryByText('No location yet.')).toBeNull();
    const providerFact = Array.from(document.querySelectorAll('.commitment-fact'))
      .find((el) => el.textContent?.includes('Provider'));
    expect(providerFact?.textContent).toContain('Fiji');
  });

  it('never renders an unsafe join link', () => {
    const details: CommitmentDetails = { joinUrl: 'javascript:alert(1)' };
    const plan = makePlan('call', { details, locationText: null, lat: null, lng: null });
    render(
      <CommitmentFacts
        meeting={{ ...baseMeeting, kind: 'call', details }}
        plan={plan}
        details={details}
        participants={[]}
        jobName={null}
        jobHref={null}
        userId="user-1"
        onAction={() => {}}
        onEdit={() => {}}
        onPhoto={() => {}}
      />,
    );
    expect(screen.queryByRole('link', { name: 'Join call' })).toBeNull();
    expect(screen.queryByText('javascript:alert(1)')).toBeNull();
    expect(screen.getByText('No number or link yet.')).toBeTruthy();
  });
});

describe('CommitmentOutcomes preview', () => {
  it('caps the preview at two rows and links to the full outcomes', () => {
    const plan = makePlan('meeting', { participantCount: 2, details: { brief: 'Walk the bathroom.' } });
    const onOpenPanel = vi.fn();
    const onAction = vi.fn();
    const { container } = render(
      <CommitmentOutcomes
        plan={plan}
        observations={[observation('o1', 'Only one note', '2026-03-02T09:04:00.000Z')]}
        decisions={[decision('d1', 'Move the soil pipe'), decision('d2', 'Keep the oak floor')]}
        actions={[action('a1', 'Order the skirting'), action('a2', 'Call the plumber'), action('a3', 'Already placed', 't1')]}
        media={media}
        onAction={onAction}
        onOpenPanel={onOpenPanel}
      />,
    );

    const rows = container.querySelectorAll('.commitment-outcome-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Order the skirting');
    expect(rows[1].textContent).toContain('Call the plumber');
    expect(container.textContent).toContain('2 open actions');
    expect(container.textContent).not.toContain('Move the soil pipe');

    fireEvent.click(screen.getByRole('button', { name: '2 open actions' }));
    expect(onOpenPanel).toHaveBeenCalledWith('outcomes');
    fireEvent.click(screen.getByRole('button', { name: 'View all outcomes' }));
    expect(onOpenPanel).toHaveBeenCalledWith('outcomes');
    fireEvent.click(rows[0] as HTMLElement);
    expect(onOpenPanel).toHaveBeenCalledWith('outcomes');
    fireEvent.click(screen.getByRole('button', { name: 'Add notes' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'capture', label: 'Add notes' });
  });

  it('uses the latest observation and open action for a call, capped at two', () => {
    const plan = makePlan('call', { participantCount: 1, locationText: null, lat: null, lng: null });
    const { container } = render(
      <CommitmentOutcomes
        plan={plan}
        observations={[
          observation('o1', 'Older note', '2026-03-02T09:01:00.000Z'),
          observation('o2', 'Newer note', '2026-03-02T09:05:00.000Z'),
        ]}
        decisions={[decision('d1', 'A decision')]}
        actions={[action('a1', 'Send the quote')]}
        media={media}
        onAction={() => {}}
        onOpenPanel={() => {}}
      />,
    );
    const rows = container.querySelectorAll('.commitment-outcome-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Newer note');
    expect(rows[0].textContent).toContain('What was said');
    expect(rows[1].textContent).toContain('Send the quote');
    expect(container.textContent).not.toContain('A decision');
  });

  it('shows the empty state with the kind capture action', () => {
    const plan = makePlan('inspection');
    const onAction = vi.fn();
    render(
      <CommitmentOutcomes
        plan={plan}
        observations={[]}
        decisions={[]}
        actions={[]}
        media={media}
        onAction={onAction}
        onOpenPanel={() => {}}
      />,
    );
    expect(screen.getByText('Nothing recorded yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Log finding' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'capture', label: 'Log finding' });
  });
});

function panelProps(overrides: Partial<React.ComponentProps<typeof CommitmentRecordPanel>> = {}) {
  const kind = overrides.plan?.kind ?? 'call';
  return {
    panel: 'more' as const,
    plan: makePlan(kind),
    meeting: { ...baseMeeting, kind },
    details: {},
    participants: [person('p1', 'Jamie')],
    decisions: [decision('d1', 'Move the pipe')],
    actions: [action('a1', 'Send the quote'), action('a2', 'Placed action', 'task-1')],
    observations: [observation('o1', 'Jamie wants it Friday.')],
    media,
    mediaByObservation: new Map(),
    jobName: null,
    linkedJob: null,
    allJobs: [],
    jobTasks: [],
    siblingMeetings: [],
    linkingJob: false,
    userId: 'user-1',
    saving: false,
    notes: '',
    notesError: null,
    onNotesChange: vi.fn(),
    onSaveNotes: vi.fn(async () => true),
    onAddParticipant: vi.fn(async () => true),
    onRemoveRow: vi.fn(async () => {}),
    onAddDecision: vi.fn(async () => {}),
    onAddAction: vi.fn(async () => {}),
    onPromoteAction: vi.fn(async () => {}),
    onLinkJob: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    files: <div data-testid="files-node" />,
    exportPanel: <div data-testid="export-node" />,
    observationsPanel: <div data-testid="observations-node" />,
    ...overrides,
  };
}

describe('CommitmentRecordPanel', () => {
  it('deletes only after an inline danger confirmation', async () => {
    const onDelete = vi.fn(async () => {});
    const props = panelProps({ panel: 'delete', onDelete });
    render(<CommitmentRecordPanel {...props} />);

    const trigger = screen.getByRole('button', { name: 'Delete commitment' });
    expect(trigger.className).toContain('commitment-btn--danger');
    fireEvent.click(trigger);
    expect(onDelete).not.toHaveBeenCalled();

    const confirm = screen.getByRole('button', { name: 'Delete permanently' });
    expect(confirm.className).toContain('commitment-btn--danger');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Delete permanently' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Delete commitment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
  });

  it('shows a delete failure inside the confirmation', async () => {
    const onDelete = vi.fn(async () => { throw new Error("Couldn't delete the commitment."); });
    render(<CommitmentRecordPanel {...panelProps({ panel: 'delete', onDelete })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete commitment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain("Couldn't delete the commitment."),
    );
  });

  it('promotes an open action, confirms decision removal and protects placed actions', async () => {
    const onPromoteAction = vi.fn(async () => {});
    const onRemoveRow = vi.fn(async () => {});
    const props = panelProps({ panel: 'outcomes', onPromoteAction, onRemoveRow });
    render(<CommitmentRecordPanel {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add to tasks' }));
    await waitFor(() => expect(onPromoteAction).toHaveBeenCalledWith(props.actions[0]));
    const removeActions = screen.getAllByRole('button', { name: 'Remove action' });
    expect(removeActions).toHaveLength(2);
    expect((removeActions[1] as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Remove decision' }));
    expect(onRemoveRow).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Remove decision confirmation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    await waitFor(() => expect(onRemoveRow).toHaveBeenCalledWith('meeting_decisions', 'd1'));
  });

  it('adds a person through the inline composer and confirms removal', async () => {
    const onAddParticipant = vi.fn(async () => true);
    const onRemoveRow = vi.fn(async () => {});
    render(<CommitmentRecordPanel {...panelProps({ panel: 'people', onAddParticipant, onRemoveRow })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
    const input = screen.getByLabelText('Add a person');
    fireEvent.change(input, { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
    await waitFor(() => expect(onAddParticipant).toHaveBeenCalledWith('Sam'));

    fireEvent.click(screen.getByRole('button', { name: 'Remove Jamie' }));
    expect(onRemoveRow).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Remove Jamie confirmation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    await waitFor(() => expect(onRemoveRow).toHaveBeenCalledWith('meeting_participants', 'p1'));
  });

  it('saves free notes and shows an inline error close to the field', async () => {
    const onSaveNotes = vi.fn(async () => false);
    const onNotesChange = vi.fn();
    const { rerender } = render(
      <CommitmentRecordPanel
        {...panelProps({ panel: 'notes', notes: 'Keep this', notesError: null, onSaveNotes, onNotesChange })}
      />,
    );
    const textarea = screen.getByRole('textbox', { name: 'Free notes' });
    expect((textarea as HTMLTextAreaElement).value).toBe('Keep this');
    fireEvent.change(textarea, { target: { value: 'Keep this and the pipe note.' } });
    expect(onNotesChange).toHaveBeenCalledWith('Keep this and the pipe note.');
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    await waitFor(() => expect(onSaveNotes).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();

    rerender(
      <CommitmentRecordPanel
        {...panelProps({
          panel: 'notes',
          notes: 'Keep this and the pipe note.',
          notesError: 'The note could not be saved.',
          onSaveNotes,
          onNotesChange,
        })}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('The note could not be saved.');
    expect(alert.previousElementSibling).toBe(screen.getByRole('textbox', { name: 'Free notes' }));
  });

  it('keeps every capability in the More composite panel', () => {
    render(<CommitmentRecordPanel {...panelProps({ panel: 'more' })} />);
    expect(screen.getByRole('heading', { name: 'Connections & files' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Free notes' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Share & export' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Delete commitment' })).toBeTruthy();
    expect(screen.getByTestId('files-node')).toBeTruthy();
    expect(screen.getByTestId('export-node')).toBeTruthy();
  });
});

describe('MeetingEditSheet', () => {
  const meetingForEdit = {
    ...baseMeeting,
    text: 'Van service — Ford Transit',
    kind: 'booking' as const,
    details: {
      brief: 'Drop the van at 10:00.',
      reference: 'BVC-48217',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
    },
  };

  it('shows kind-specific fields and keeps hidden values when Type changes', async () => {
    const onSave = vi.fn(async () => {});
    const onClose = vi.fn();
    render(
      <MeetingEditSheet
        meeting={meetingForEdit}
        jobs={[]}
        saving={false}
        onClose={onClose}
        onSave={onSave}
      />,
    );

    const type = screen.getByLabelText('Type');
    expect((screen.getByLabelText('Booking reference') as HTMLInputElement).value).toBe('BVC-48217');
    expect((screen.getByLabelText('Provider') as HTMLInputElement).value).toBe('Bath Van Centre');
    expect((screen.getByLabelText('Cost') as HTMLInputElement).value).toBe('£240');
    expect((screen.getByLabelText('Booking link') as HTMLInputElement).value).toBe(
      'https://book.example.com/bvc-48217',
    );
    expect((screen.getByLabelText('Brief') as HTMLTextAreaElement).value).toBe('Drop the van at 10:00.');

    fireEvent.change(type, { target: { value: 'call' } });
    expect(screen.getByLabelText('Phone number')).toBeTruthy();
    expect(screen.getByLabelText('Join link')).toBeTruthy();
    expect(screen.getByLabelText('Agenda')).toBeTruthy();
    expect(screen.queryByLabelText('Booking reference')).toBeNull();

    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '07700 900123' } });
    fireEvent.change(type, { target: { value: 'booking' } });
    expect((screen.getByLabelText('Booking reference') as HTMLInputElement).value).toBe('BVC-48217');
    expect((screen.getByLabelText('Provider') as HTMLInputElement).value).toBe('Bath Van Centre');
    expect((screen.getByLabelText('Cost') as HTMLInputElement).value).toBe('£240');
    expect((screen.getByLabelText('Brief') as HTMLTextAreaElement).value).toBe('Drop the van at 10:00.');
    expect(screen.queryByLabelText('Phone number')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save commitment' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'booking',
        details: {
          brief: 'Drop the van at 10:00.',
          phone: '07700 900123',
          reference: 'BVC-48217',
          provider: 'Bath Van Centre',
          cost: '£240',
          bookingUrl: 'https://book.example.com/bvc-48217',
        },
      }),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps a day-only commitment on its day with No fixed time and clears it when a time is added', async () => {
    const onSave = vi.fn(async () => {});
    render(
      <MeetingEditSheet
        meeting={{ ...baseMeeting, text: 'Call Sam', kind: 'call', start_time: null, planned_date: '2026-12-18' }}
        jobs={[]}
        saving={false}
        onClose={() => {}}
        onSave={onSave}
      />,
    );
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-18');
    expect((screen.getByLabelText('Time (optional)') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Save commitment' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      startTime: null, plannedDate: '2026-12-18',
    })));
  });

  it('rejects a bad link in the sheet before saving', async () => {
    const onSave = vi.fn(async () => {});
    render(
      <MeetingEditSheet
        meeting={meetingForEdit}
        jobs={[]}
        saving={false}
        onClose={() => {}}
        onSave={onSave}
      />,
    );
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'call' } });
    fireEvent.change(screen.getByLabelText('Join link'), { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save commitment' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'joinUrl must be an http or https link.',
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it('rejects an empty title and closes from the sheet close button', async () => {
    const onSave = vi.fn(async () => {});
    const onClose = vi.fn();
    render(
      <MeetingEditSheet
        meeting={meetingForEdit}
        jobs={[]}
        saving={false}
        onClose={onClose}
        onSave={onSave}
      />,
    );
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save commitment' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Give this commitment a title.');
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('observation deletion confirmation', () => {
  it('asks for confirmation with danger styling before removing an observation', () => {
    const onDelete = vi.fn();
    const observationRow = observation('o1', 'Loose tile by the door.');
    render(
      <MeetingObservationTile
        observation={observationRow}
        media={[]}
        saving={false}
        variant="detail"
        onDelete={onDelete}
        onAddMedia={async () => true}
        onSaveEdit={async () => true}
      />,
    );
    const remove = screen.getByRole('button', { name: 'Remove observation' });
    expect(remove.className).toContain('meeting-pill--danger');
    fireEvent.click(remove);
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', { name: 'Confirm remove' });
    expect(confirm.className).toContain('meeting-pill--danger');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirm remove' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Remove observation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe('read detail round-trip', () => {
  it('keeps the hidden kind fields in the stored object', () => {
    const raw = {
      phone: '+44 7700 900123',
      joinUrl: 'https://meet.example.com/room',
      reference: 'BVC-48217',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
      brief: 'Drop the van at 10:00.',
    };
    const read = readCommitmentDetails(raw);
    expect(Object.keys(read).sort()).toEqual(
      ['bookingUrl', 'brief', 'cost', 'joinUrl', 'phone', 'provider', 'reference'].sort(),
    );
  });
});
