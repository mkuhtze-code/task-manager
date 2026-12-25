'use client';

import { useState, type ReactNode } from 'react';
import { HoldToConfirm } from '@/lib/ui/motion';
import type {
  Meeting,
  MeetingAction,
  MeetingDecision,
  MeetingMedia,
  MeetingObservation,
  MeetingParticipant,
} from '@/lib/meetingTypes';
import type { Job } from '@/lib/jobTypes';
import type { CommitmentPanel, CommitmentPlan } from '@/lib/meetings/commitmentDetail';
import type { CommitmentDetails } from '@/lib/meetings/commitmentDetails';
import MeetingObservations from '@/components/MeetingObservations';
import MeetingInlineComposer from '@/components/meetings/MeetingInlineComposer';
import { MeetingConnections } from '@/components/MeetingConnections';
import MeetingTripPill from '@/components/MeetingTripPill';
import { TrashIcon } from '@/components/icons';
import type { CapturedMedia } from '@/lib/meetingCapture';

export type ConnectedTask = { id: string; text: string; status: string };

function RemoveButton({
  ariaLabel,
  question,
  onConfirm,
  disabled = false,
}: {
  ariaLabel: string;
  question: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        className="commitment-icon-btn commitment-icon-btn--danger"
        aria-label={ariaLabel}
        title={disabled ? 'Remove the task link before removing this action.' : undefined}
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        <TrashIcon size={15} />
      </button>
    );
  }
  return (
    <div className="commitment-confirm" role="group" aria-label={`${ariaLabel} confirmation`}>
      <span>{question}</span>
      <button
        type="button"
        className="commitment-btn commitment-btn--danger"
        onClick={() => {
          setConfirming(false);
          onConfirm();
        }}
      >
        Confirm remove
      </button>
      <button type="button" className="commitment-btn commitment-btn--quiet" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </div>
  );
}

function PeoplePanel({
  people,
  saving,
  onAdd,
  onRemove,
}: {
  people: MeetingParticipant[];
  saving: boolean;
  onAdd: (name: string) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  return (
    <section id="meeting-attendees" className="commitment-panel-section" aria-label="People">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">People</span>
          <h3>In the room <span className="commitment-count">{people.length}</span></h3>
        </div>
        <button type="button" className="commitment-btn commitment-btn--quiet" onClick={() => setAdding((v) => !v)} disabled={saving}>
          {adding ? 'Cancel' : 'Add person'}
        </button>
      </header>
      {adding ? (
        <MeetingInlineComposer
          id="meeting-attendee-input"
          label="Add a person"
          placeholder="Name"
          value={name}
          submitLabel="Add person"
          disabled={saving}
          onChange={setName}
          onSubmit={() => {
            void (async () => {
              const ok = await onAdd(name);
              if (ok) {
                setName('');
                setAdding(false);
              }
            })();
          }}
        />
      ) : null}
      {people.length === 0 && !adding ? (
        <p className="commitment-empty">No one listed yet. Add the people in the room so decisions and actions have an owner.</p>
      ) : null}
      {people.length ? (
        <ul className="commitment-people-rows" aria-label="Meeting attendees">
          {people.map((person) => (
            <li key={person.id} className="commitment-person-row">
              <span>{person.name}</span>
              <RemoveButton
                ariaLabel={`Remove ${person.name}`}
                question={`Remove ${person.name}?`}
                onConfirm={() => onRemove(person.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function DecisionsPanel({
  decisions,
  saving,
  onAdd,
  onRemove,
}: {
  decisions: MeetingDecision[];
  saving: boolean;
  onAdd: (text: string) => Promise<void>;
  onRemove: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  return (
    <section id="meeting-decisions" className="commitment-panel-section" aria-label="Decisions">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">Agreed</span>
          <h3>Decisions <span className="commitment-count">{decisions.length}</span></h3>
        </div>
        <button type="button" className="commitment-btn commitment-btn--quiet" onClick={() => setAdding((v) => !v)} disabled={saving}>
          {adding ? 'Cancel' : 'Add decision'}
        </button>
      </header>
      {adding ? (
        <MeetingInlineComposer
          id="meeting-decision-input"
          label="Record a decision"
          placeholder="What was agreed?"
          value={text}
          submitLabel="Add decision"
          disabled={saving}
          onChange={setText}
          onSubmit={() => {
            void (async () => {
              if (!text.trim()) return;
              await onAdd(text);
              setText('');
              setAdding(false);
            })();
          }}
        />
      ) : null}
      {decisions.length === 0 && !adding ? (
        <p className="commitment-empty">No decisions recorded. Write down what was agreed while it is still fresh.</p>
      ) : null}
      {decisions.length ? (
        <ol className="meeting-ledger" aria-label="Decisions recorded">
          {decisions.map((decision, index) => (
            <li key={decision.id} className="meeting-ledger__row">
              <span className="meeting-ledger__index">{String(index + 1).padStart(2, '0')}</span>
              <span className="meeting-ledger__text">{decision.text}</span>
              <RemoveButton
                ariaLabel="Remove decision"
                question="Remove this decision?"
                onConfirm={() => onRemove(decision.id)}
              />
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function ActionsPanel({
  actions,
  saving,
  onAdd,
  onPromote,
  onRemove,
}: {
  actions: MeetingAction[];
  saving: boolean;
  onAdd: (text: string) => Promise<void>;
  onPromote: (action: MeetingAction) => Promise<void>;
  onRemove: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  return (
    <section id="meeting-actions" className="commitment-panel-section" aria-label="Actions">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">Follow-through</span>
          <h3>Actions <span className="commitment-count">{actions.length}</span></h3>
        </div>
        <button type="button" className="commitment-btn commitment-btn--quiet" onClick={() => setAdding((v) => !v)} disabled={saving}>
          {adding ? 'Cancel' : 'Add action'}
        </button>
      </header>
      {adding ? (
        <MeetingInlineComposer
          id="meeting-action-input"
          label="Record an action"
          placeholder="What needs to happen next?"
          value={text}
          submitLabel="Add action"
          disabled={saving}
          onChange={setText}
          onSubmit={() => {
            void (async () => {
              if (!text.trim()) return;
              await onAdd(text);
              setText('');
              setAdding(false);
            })();
          }}
        />
      ) : null}
      {actions.length === 0 && !adding ? (
        <p className="commitment-empty">No actions yet. Each action is a loop; place it in the task ledger so it appears on your day.</p>
      ) : null}
      {actions.length ? (
        <ul className="meeting-action-list" aria-label="Meeting actions">
          {actions.map((action) => (
            <li key={action.id} className="meeting-action-row" data-placement={action.task_id ? 'ledger' : 'open'}>
              <span className="meeting-action-row__mark" aria-hidden="true" />
              <div className="meeting-action-row__main">
                <span className="meeting-action-row__text">{action.text}</span>
                <small className="meeting-action-row__state">
                  {action.task_id ? 'In the task ledger' : 'Open loop — not yet in the task ledger'}
                </small>
              </div>
              {action.task_id ? (
                <span className="meeting-source-tag" aria-label="Added to task ledger">Placed</span>
              ) : (
                <button
                  type="button"
                  className="commitment-btn commitment-btn--quiet"
                  disabled={Boolean(promotingId) || saving}
                  onClick={() => {
                    setPromotingId(action.id);
                    void onPromote(action).finally(() => setPromotingId(null));
                  }}
                >
                  {promotingId === action.id ? 'Adding…' : 'Add to tasks'}
                </button>
              )}
              <RemoveButton
                ariaLabel="Remove action"
                question="Remove this action?"
                disabled={Boolean(action.task_id)}
                onConfirm={() => onRemove(action.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ConnectionsPanel({
  meeting,
  plan,
  job,
  allJobs,
  jobTasks,
  siblingMeetings,
  linking,
  onLinkJob,
  userId,
  files,
}: {
  meeting: Meeting;
  plan: CommitmentPlan;
  job: Job | null;
  allJobs: Job[];
  jobTasks: ConnectedTask[];
  siblingMeetings: Meeting[];
  linking: boolean;
  onLinkJob: (jobId: string | null) => void;
  userId: string;
  files: ReactNode;
}) {
  return (
    <section className="commitment-panel-section" aria-label="Connections and files">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">Linked</span>
          <h3>Connections &amp; files</h3>
        </div>
      </header>
      <MeetingTripPill userId={userId} meetingStartIso={meeting.start_time} />
      <MeetingConnections
        meeting={meeting}
        job={job}
        allJobs={allJobs}
        jobTasks={jobTasks}
        siblingMeetings={siblingMeetings}
        linking={linking}
        onLinkJob={onLinkJob}
      />
      {files}
      <span className="commitment-sr-note">{plan.kindLabel}</span>
    </section>
  );
}

function NotesPanel({
  notes,
  notesError,
  saving,
  onChange,
  onSave,
}: {
  notes: string;
  notesError: string | null;
  saving: boolean;
  onChange: (value: string) => void;
  onSave: () => Promise<boolean>;
}) {
  const [saved, setSaved] = useState(false);
  return (
    <section id="meeting-freeform-notes" className="commitment-panel-section" aria-label="Free notes">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">Free text</span>
          <h3>Free notes</h3>
        </div>
      </header>
      <label className="commitment-field-label" htmlFor="meeting-notes-textarea">Free notes</label>
      <textarea
        id="meeting-notes-textarea"
        className="commitment-textarea"
        value={notes}
        onChange={(event) => {
          setSaved(false);
          onChange(event.target.value);
        }}
        onBlur={() => {
          void onSave().then((ok) => { if (ok) setSaved(true); });
        }}
        placeholder="Free-form notes for this commitment"
        rows={5}
      />
      {notesError ? <p className="commitment-error" role="alert">{notesError}</p> : null}
      <div className="commitment-panel-actions">
        <button
          type="button"
          className="commitment-btn commitment-btn--quiet"
          disabled={saving}
          onClick={() => {
            void onSave().then((ok) => { if (ok) setSaved(true); });
          }}
        >
          Save notes
        </button>
        {saved && !notesError ? <span className="commitment-saved" role="status">Notes saved.</span> : null}
      </div>
    </section>
  );
}

function ExportPanel({ children }: { children: ReactNode }) {
  return (
    <section className="commitment-panel-section" aria-label="Share and export">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">Share</span>
          <h3>Share &amp; export</h3>
        </div>
      </header>
      {children}
    </section>
  );
}

function DeletePanel({
  text,
  saving,
  onDelete,
}: {
  text: string;
  saving: boolean;
  onDelete: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="commitment-panel-section commitment-danger-zone" aria-label="Delete commitment">
      <header className="commitment-panel-head">
        <div>
          <span className="commitment-kicker">Danger</span>
          <h3>Delete commitment</h3>
        </div>
      </header>
      <p className="commitment-empty">Delete this {text} and all its notes, media links, decisions and actions. This cannot be undone.</p>
      {!confirming ? (
        <button type="button" className="commitment-btn commitment-btn--danger" disabled={saving} onClick={() => setConfirming(true)}>
          Delete commitment
        </button>
      ) : (
        <div className="commitment-confirm" role="group" aria-label="Delete commitment confirmation">
          <span>Delete this {text} permanently?</span>
          <HoldToConfirm
            className="commitment-btn commitment-btn--danger"
            hint="Hold to delete"
            disabled={saving}
            onClickFallback={() => {
              setError(null);
              void onDelete().catch((e) => setError(e instanceof Error ? e.message : "Couldn't delete this commitment."));
            }}
            onConfirm={() => {
              setError(null);
              void onDelete().catch((e) => setError(e instanceof Error ? e.message : "Couldn't delete this commitment."));
            }}
          >
            {saving ? 'Deleting…' : 'Delete permanently'}
          </HoldToConfirm>
          <button type="button" className="commitment-btn commitment-btn--quiet" disabled={saving} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {error ? <p className="commitment-error" role="alert">{error}</p> : null}
    </section>
  );
}

export type CommitmentRecordPanelProps = {
  panel: CommitmentPanel;
  plan: CommitmentPlan;
  meeting: Meeting;
  details: CommitmentDetails;
  participants: MeetingParticipant[];
  decisions: MeetingDecision[];
  actions: MeetingAction[];
  observations: MeetingObservation[];
  media: MeetingMedia[];
  mediaByObservation: Map<string, MeetingMedia[]>;
  jobName: string | null;
  linkedJob: Job | null;
  allJobs: Job[];
  jobTasks: ConnectedTask[];
  siblingMeetings: Meeting[];
  linkingJob: boolean;
  userId: string;
  saving: boolean;
  notes: string;
  notesError: string | null;
  onNotesChange: (value: string) => void;
  onSaveNotes: () => Promise<boolean>;
  onAddParticipant: (name: string) => Promise<boolean>;
  onRemoveRow: (table: string, id: string) => Promise<void>;
  onAddDecision: (text: string) => Promise<void>;
  onAddAction: (text: string) => Promise<void>;
  onPromoteAction: (action: MeetingAction) => Promise<void>;
  onLinkJob: (jobId: string | null) => Promise<void>;
  onDelete: () => Promise<void>;
  files: ReactNode;
  exportPanel: ReactNode;
  observationsPanel: ReactNode;
};

/** One full record panel, shared by phone sheets and desktop inspector tabs. */
export default function CommitmentRecordPanel(props: CommitmentRecordPanelProps) {
  const { panel } = props;
  const deleteWord = props.plan.kind === 'other' ? 'commitment' : props.plan.kindLabel.toLowerCase();

  if (panel === 'record') {
    return <div className="commitment-panel-stack">{props.observationsPanel}</div>;
  }
  if (panel === 'outcomes') {
    return (
      <div className="commitment-panel-stack">
        <DecisionsPanel
          decisions={props.decisions}
          saving={props.saving}
          onAdd={props.onAddDecision}
          onRemove={(id) => void props.onRemoveRow('meeting_decisions', id)}
        />
        <ActionsPanel
          actions={props.actions}
          saving={props.saving}
          onAdd={props.onAddAction}
          onPromote={props.onPromoteAction}
          onRemove={(id) => void props.onRemoveRow('meeting_actions', id)}
        />
      </div>
    );
  }
  if (panel === 'people') {
    return (
      <div className="commitment-panel-stack">
        <PeoplePanel
          people={props.participants}
          saving={props.saving}
          onAdd={props.onAddParticipant}
          onRemove={(id) => void props.onRemoveRow('meeting_participants', id)}
        />
      </div>
    );
  }
  if (panel === 'connections') {
    return (
      <div className="commitment-panel-stack">
        <ConnectionsPanel
          meeting={props.meeting}
          plan={props.plan}
          job={props.linkedJob}
          allJobs={props.allJobs}
          jobTasks={props.jobTasks}
          siblingMeetings={props.siblingMeetings}
          linking={props.linkingJob}
          onLinkJob={(id) => void props.onLinkJob(id)}
          userId={props.userId}
          files={props.files}
        />
      </div>
    );
  }
  if (panel === 'notes') {
    return (
      <div className="commitment-panel-stack">
        <NotesPanel
          notes={props.notes}
          notesError={props.notesError}
          saving={props.saving}
          onChange={props.onNotesChange}
          onSave={props.onSaveNotes}
        />
      </div>
    );
  }
  if (panel === 'export') {
    return (
      <div className="commitment-panel-stack">
        <ExportPanel>{props.exportPanel}</ExportPanel>
      </div>
    );
  }
  if (panel === 'delete') {
    return (
      <div className="commitment-panel-stack">
        <DeletePanel text={deleteWord} saving={props.saving} onDelete={props.onDelete} />
      </div>
    );
  }

  return (
    <div className="commitment-panel-stack commitment-more-tab">
      <ConnectionsPanel
        meeting={props.meeting}
        plan={props.plan}
        job={props.linkedJob}
        allJobs={props.allJobs}
        jobTasks={props.jobTasks}
        siblingMeetings={props.siblingMeetings}
        linking={props.linkingJob}
        onLinkJob={(id) => void props.onLinkJob(id)}
        userId={props.userId}
        files={props.files}
      />
      <NotesPanel
        notes={props.notes}
        notesError={props.notesError}
        saving={props.saving}
        onChange={props.onNotesChange}
        onSave={props.onSaveNotes}
      />
      <ExportPanel>{props.exportPanel}</ExportPanel>
      <DeletePanel text={deleteWord} saving={props.saving} onDelete={props.onDelete} />
    </div>
  );
}
