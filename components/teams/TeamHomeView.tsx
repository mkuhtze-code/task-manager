'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { authedGet, authedSend } from '@/lib/authedFetch';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useAuth } from '@/lib/auth/AuthContext';
import { supabase } from '@/lib/supabaseClient';
import { MEDIA_BUCKET } from '@/lib/mediaCloud';
import type {
  MemberAssignment,
  MemberOffer,
  MemberReport,
  MemberTeamWork,
  TeamBoard,
  TeamHome,
} from '@/lib/teams/dashboard';
import type { WorkReportStatus, WorkReportView } from '@/lib/teams/workReports';
import type { WorkAssignmentView } from '@/lib/teams/workAssignments';
import type { TaskOfferView } from '@/lib/teams/taskOffers';

type DashboardResponse = TeamHome & { error?: string };
type ReportResponse = { report?: WorkReportView; error?: string };

function plainError(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html/i.test(text)) return fallback;
  return text;
}

function shortDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

function timeText(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function dueText(work: WorkAssignmentView): string | null {
  if (work.kind === 'job') return shortDate(work.scheduledDate);
  const day = shortDate(work.startsAt);
  const time = timeText(work.startsAt);
  if (!day) return null;
  return time ? `${day}, ${time}` : day;
}

function roleText(role: string): string {
  if (role === 'owner') return 'owner';
  if (role === 'admin') return 'admin';
  return 'member';
}

function nameText(person: { displayName?: string | null; email?: string | null; name?: string | null }): string {
  return person.displayName || person.name || person.email || 'Teammate';
}

function progressText(work: WorkAssignmentView): string {
  if (work.kind === 'job' && work.progress && work.progress.total > 0) {
    return `${work.progress.done} of ${work.progress.total} tasks done`;
  }
  if (work.kind === 'job') return 'Job';
  return 'Meeting';
}

function latestReportFor(reports: WorkReportView[], assignmentId: string): WorkReportView | null {
  const list = reports.filter((report) => report.assignmentId === assignmentId);
  if (list.length === 0) return null;
  return list.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

function isDoneWork(work: WorkAssignmentView, reports: WorkReportView[]): boolean {
  const latest = latestReportFor(reports, work.id);
  if (latest?.status === 'done') return true;
  return Boolean(
    work.kind === 'job' &&
      work.progress &&
      work.progress.total > 0 &&
      work.progress.done === work.progress.total
  );
}

function ReportPhoto({ report }: { report: { photoUrl: string | null } }) {
  if (!report.photoUrl) return null;
  return (
    <a
      href={report.photoUrl}
      target="_blank"
      rel="noreferrer"
      className="teams-home__photo-link"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={report.photoUrl} alt="Photo attached to the report" className="teams-home__photo" />
    </a>
  );
}

function TeamBoardView({ board }: { board: TeamBoard }) {
  const openWork = board.work.filter((row) => row.status === 'open');
  const pendingOffers = board.offers.filter((row) => row.status === 'pending');
  const trackedOffers = board.offers.filter(
    (row) => row.status === 'pending' || row.status === 'accepted'
  );
  const doneCount = openWork.filter((row) => isDoneWork(row, board.reports)).length;
  const dueWork = openWork
    .filter((row) => Boolean(row.scheduledDate || row.startsAt))
    .slice()
    .sort((a, b) => {
      const at = a.kind === 'job' ? a.scheduledDate ?? '' : a.startsAt ?? '';
      const bt = b.kind === 'job' ? b.scheduledDate ?? '' : b.startsAt ?? '';
      return at.localeCompare(bt);
    });

  const memberRows = board.members.map((member) => {
    const items = [
      ...openWork
        .filter((row) => row.targetUserId === member.userId)
        .map((row) => row.title),
      ...trackedOffers
        .filter((row) => row.targetUserId === member.userId)
        .map((row) => `Task: ${row.title} (${row.statusLabel})`),
    ];
    return { member, items };
  });

  return (
    <div className="teams-home__board" data-testid="team-dashboard">
      <header className="teams-home__hero">
        <p className="teams-home__kicker">Team dashboard</p>
        <h1 className="teams-home__title">{board.teamName}</h1>
        <p className="teams-home__meta">
          You are the {roleText(board.viewerRole)}. You see all team work and reports.
        </p>
        <Link href={`/teams/${board.teamId}`} className="teams-home__setup-link">
          Setup and invites
        </Link>
      </header>

      <div className="teams-home__stats" aria-label="Team summary">
        <div className="teams-home__stat">
          <strong>{openWork.length + trackedOffers.length}</strong>
          <span>Open</span>
        </div>
        <div className="teams-home__stat">
          <strong>{dueWork.length}</strong>
          <span>Due</span>
        </div>
        <div className="teams-home__stat">
          <strong>{doneCount}</strong>
          <span>Done</span>
        </div>
        <div className="teams-home__stat">
          <strong>{board.reports.length}</strong>
          <span>Reports</span>
        </div>
      </div>

      <section className="teams-home__section" aria-labelledby="team-on-heading">
        <h2 id="team-on-heading" className="teams-home__section-heading">
          What the team is on
        </h2>
        {openWork.length === 0 && trackedOffers.length === 0 ? (
          <p className="teams-home__empty">No open work yet. Give a task, job or meeting from Today, Jobs or Meetings.</p>
        ) : (
          <ul className="teams-home__list">
            {openWork.map((work) => {
              const latest = latestReportFor(board.reports, work.id);
              const due = dueText(work);
              return (
                <li key={work.id} className="teams-home__item">
                  <details className="teams-home__fold">
                    <summary className="teams-home__fold-summary">
                      <span className="teams-home__item-main">
                        <strong className="teams-home__item-title">{work.title}</strong>
                        <span className="teams-home__item-sub">
                          {work.kind === 'job' ? 'Job' : 'Meeting'} for{' '}
                          {work.targetName || 'a teammate'}
                          {due ? ` · Due ${due}` : ''}
                        </span>
                      </span>
                      <span className="teams-home__fold-end">
                        <span className={`teams-home__chip teams-home__chip--${work.kind}`}>
                          {latest ? latest.statusLabel : work.statusLabel}
                        </span>
                        <span className="teams-home__fold-chevron" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 20 20" fill="none">
                            <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                      </span>
                    </summary>
                    <div className="teams-home__fold-body">
                      <p>Given by {work.createdByName || 'a manager'}.</p>
                      <p>{progressText(work)}</p>
                      {latest ? (
                        <p>
                          Last report: {latest.statusLabel}
                          {latest.note ? ` — ${latest.note}` : ''}
                        </p>
                      ) : (
                        <p>No report yet. The teammate can send one from their Teams page.</p>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
            {trackedOffers.map((offer) => (
              <li
                key={`offer-${offer.id}`}
                className="teams-home__item"
                data-testid="team-task-offer"
                data-offer-status={offer.status}
              >
                <details className="teams-home__fold">
                  <summary className="teams-home__fold-summary">
                    <span className="teams-home__item-main">
                      <strong className="teams-home__item-title">{offer.title}</strong>
                      <span className="teams-home__item-sub">
                        Task for {offer.targetName || 'a teammate'}
                        {offer.suggestedMins ? ` · ${offer.suggestedMins} min` : ''}
                        {' · '}
                        {offer.status === 'pending'
                          ? 'Waiting for accept in Today'
                          : offer.statusLabel}
                      </span>
                    </span>
                    <span className="teams-home__fold-end">
                      <span className="teams-home__chip teams-home__chip--task">
                        {offer.statusLabel}
                      </span>
                      <span className="teams-home__fold-chevron" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 20 20" fill="none">
                          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </span>
                  </summary>
                  <div className="teams-home__fold-body">
                    <p>Offered by {offer.createdByName || 'a manager'}.</p>
                    {offer.notes ? <p>{offer.notes}</p> : null}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="teams-home__section" aria-labelledby="team-who-heading">
        <h2 id="team-who-heading" className="teams-home__section-heading">
          Who is on what
        </h2>
        <ul className="teams-home__member-list">
          {memberRows.map(({ member, items }) => (
            <li key={member.userId} className="teams-home__member">
              <span className="teams-home__member-name">
                <strong>{nameText(member)}</strong>
                <span className="teams-home__member-role">{roleText(member.role)}</span>
              </span>
              <span className="teams-home__member-work">
                {items.length > 0 ? items.join(', ') : 'No open work. Give this teammate a task, job or meeting.'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="teams-home__section" aria-labelledby="team-due-heading">
        <h2 id="team-due-heading" className="teams-home__section-heading">
          What is due
        </h2>
        {dueWork.length === 0 ? (
          <p className="teams-home__empty">No due dates set. Add a day to a job or meeting so it shows here.</p>
        ) : (
          <ul className="teams-home__list">
            {dueWork.map((work) => (
              <li key={`due-${work.id}`} className="teams-home__row">
                <span className="teams-home__item-main">
                  <strong className="teams-home__item-title">{work.title}</strong>
                  <span className="teams-home__item-sub">
                    {work.targetName || 'A teammate'}
                  </span>
                </span>
                <span className="teams-home__due">{dueText(work)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="teams-home__section" aria-labelledby="team-back-heading">
        <h2 id="team-back-heading" className="teams-home__section-heading">
          What has come back
        </h2>
        {board.reports.length === 0 ? (
          <p className="teams-home__empty">No reports have come back yet. Teammates send them from their Teams page.</p>
        ) : (
          <ul className="teams-home__list">
            {board.reports.map((report) => (
              <li key={report.id} className="teams-home__report" data-testid="team-report">
                <div className="teams-home__report-head">
                  <strong>{report.reporterName || 'A teammate'}</strong>
                  <span
                    className={`teams-home__chip teams-home__chip--${report.status}`}
                  >
                    {report.statusLabel}
                  </span>
                </div>
                <p className="teams-home__report-work">{report.assignmentTitle}</p>
                {report.note ? <p className="teams-home__report-note">{report.note}</p> : null}
                <ReportPhoto report={report} />
                <span className="teams-home__report-time">
                  {shortDate(report.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function extFromMime(type: string): string {
  if (type.includes('png')) return 'png';
  if (type.includes('webp')) return 'webp';
  if (type.includes('gif')) return 'gif';
  return 'jpg';
}

function MemberReportForm({
  userId,
  teamId,
  assignment,
  onSaved,
  onCancel,
}: {
  userId: string | null;
  teamId: string;
  assignment: MemberAssignment;
  onSaved: (report: WorkReportView) => void;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<WorkReportStatus>('on_track');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      let photoPath: string | null = null;
      if (photo) {
        if (!userId) {
          setError('Sign in again to add a photo.');
          return;
        }
        const reportId = crypto.randomUUID();
        const path = `${userId}/team-reports/${assignment.id}/${reportId}.${extFromMime(photo.type)}`;
        const { error: uploadError } = await supabase.storage
          .from(MEDIA_BUCKET)
          .upload(path, photo, {
            contentType: photo.type || 'image/jpeg',
            upsert: false,
          });
        if (uploadError) {
          setError('Could not upload the photo. Try again.');
          return;
        }
        photoPath = path;
      }
      const res = await authedSend<ReportResponse>(
        `/api/teams/${teamId}/work/${assignment.id}/reports`,
        'POST',
        { status, note: note.trim(), photoPath }
      );
      if (!res.ok || !res.data.report) {
        setError(plainError(res.data.error, 'Could not send the report. Try again.'));
        return;
      }
      onSaved(res.data.report);
    } catch {
      setError('Could not send the report.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="teams-home__report-form" onSubmit={submit}>
      <label className="teams-home__field">
        <span>Status</span>
        <select
          className="teams-home__input"
          value={status}
          onChange={(event) => setStatus(event.target.value as WorkReportStatus)}
          disabled={busy}
        >
          <option value="on_track">On track</option>
          <option value="blocked">Blocked</option>
          <option value="done">Done</option>
        </select>
      </label>
      <label className="teams-home__field">
        <span>Note</span>
        <textarea
          className="teams-home__input teams-home__textarea"
          value={note}
          maxLength={2000}
          rows={3}
          placeholder="What should the team know?"
          onChange={(event) => setNote(event.target.value)}
          disabled={busy}
        />
      </label>
      <label className="teams-home__field">
        <span>Photo (optional)</span>
        <input
          className="teams-home__file"
          type="file"
          accept="image/*"
          onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
          disabled={busy}
        />
      </label>
      {error ? (
        <p className="teams-home__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="teams-home__form-actions">
        <button type="submit" className="btn btn-steel" disabled={busy}>
          {busy ? 'Sending…' : 'Send report'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function MemberWorkCard({
  userId,
  assignment,
  reports,
  onReportSaved,
}: {
  userId: string | null;
  assignment: MemberAssignment;
  reports: MemberReport[];
  onReportSaved: (report: WorkReportView) => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const latest = latestReportFor(reports, assignment.id);
  const due = dueText(assignment);
  const openHref =
    assignment.resultId && assignment.kind === 'job'
      ? `/jobs/${assignment.resultId}`
      : assignment.resultId && assignment.kind === 'meeting'
        ? `/meetings/${assignment.resultId}`
        : null;
  const copyLabel =
    assignment.kind === 'job' ? 'Open in Jobs' : 'Open in Meetings';

  async function markDone() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await authedSend<ReportResponse>(
        `/api/teams/${assignment.teamId}/work/${assignment.id}/reports`,
        'POST',
        { status: 'done', note: '', photoPath: null }
      );
      if (!res.ok || !res.data.report) {
        setError(plainError(res.data.error, 'Could not mark this done. Try again.'));
        return;
      }
      onReportSaved(res.data.report);
      setNotice('You marked this done. The team dashboard has it.');
    } catch {
      setError('Could not mark this done.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="teams-home__work-card" data-testid="member-team-work">
      <div className="teams-home__work-head">
        <span className="teams-home__work-kind">
          {assignment.kind === 'job' ? 'Job' : 'Meeting'} · {assignment.teamName}
        </span>
        <span
          className={`teams-home__chip teams-home__chip--${
            latest ? latest.status : 'open'
          }`}
        >
          {latest ? latest.statusLabel : 'Open'}
        </span>
      </div>
      <h3 className="teams-home__work-title">{assignment.title}</h3>
      <p className="teams-home__work-meta">
        From {assignment.createdByName || 'your team'}
        {due ? ` · Due ${due}` : ''}
      </p>
      <p className="teams-home__work-meta">{progressText(assignment)}</p>

      {latest?.note ? (
        <p className="teams-home__last-note">
          Last report: {latest.statusLabel} — {latest.note}
        </p>
      ) : null}
      {latest ? <ReportPhoto report={latest} /> : null}
      {notice ? (
        <p className="teams-home__notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="teams-home__error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="teams-home__work-actions">
        {openHref ? (
          <Link href={openHref} className="teams-home__action-link">
            {copyLabel}
          </Link>
        ) : null}
        <button
          type="button"
          className="btn btn-steel"
          disabled={busy || latest?.status === 'done'}
          onClick={() => void markDone()}
        >
          {latest?.status === 'done' ? 'Done' : busy ? 'Saving…' : 'Mark done'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setFormOpen((value) => !value)}
          aria-expanded={formOpen}
        >
          {formOpen ? 'Close report' : 'Report back'}
        </button>
      </div>

      {formOpen ? (
        <MemberReportForm
          userId={userId}
          teamId={assignment.teamId}
          assignment={assignment}
          onSaved={(report) => {
            onReportSaved(report);
            setFormOpen(false);
            setNotice('Report sent. The team dashboard has it.');
          }}
          onCancel={() => setFormOpen(false)}
        />
      ) : null}
    </li>
  );
}

function MemberOfferView({
  offer,
  onResponded,
}: {
  offer: MemberOffer;
  onResponded: (offer: MemberOffer, action: 'accept' | 'decline') => Promise<void>;
}) {
  const [busyAction, setBusyAction] = useState<'accept' | 'decline' | null>(null);
  const [error, setError] = useState('');

  async function respond(action: 'accept' | 'decline') {
    if (busyAction) return;
    setBusyAction(action);
    setError('');
    try {
      await onResponded(offer, action);
    } catch {
      setError('Could not answer this task offer. Try again.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <li className="teams-home__work-card" data-testid="member-task-offer">
      <div className="teams-home__work-head">
        <span className="teams-home__work-kind">Task · {offer.teamName}</span>
        <span className="teams-home__chip teams-home__chip--pending">
          {offer.statusLabel}
        </span>
      </div>
      <h3 className="teams-home__work-title">{offer.title}</h3>
      <p className="teams-home__work-meta">
        From {offer.createdByName || 'your team'}
        {offer.suggestedMins ? ` · ${offer.suggestedMins} min` : ''}
      </p>
      {offer.notes ? <p className="teams-home__last-note">{offer.notes}</p> : null}
      {error ? (
        <p className="teams-home__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="teams-home__work-actions">
        <button
          type="button"
          className="btn btn-steel"
          disabled={busyAction !== null}
          onClick={() => void respond('accept')}
        >
          {busyAction === 'accept' ? 'Accepting…' : 'Accept'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busyAction !== null}
          onClick={() => void respond('decline')}
        >
          {busyAction === 'decline' ? 'Declining…' : 'Decline'}
        </button>
      </div>
    </li>
  );
}

function MemberHomeView({
  home,
  userId,
  setHome,
}: {
  home: TeamHome;
  userId: string | null;
  setHome: React.Dispatch<React.SetStateAction<TeamHome | null>>;
}) {
  const work = home.myWork as MemberTeamWork;
  const openAssignments = work.assignments.filter((row) => row.status === 'open');
  const pendingOffers = work.offers.filter((row) => row.status === 'pending');
  const teamNames = home.teams.map((team) => team.teamName).join(', ');

  function saveReport(report: WorkReportView) {
    setHome((current) => {
      if (!current?.myWork) return current;
      const team = current.teams.find((row) => row.teamId === report.teamId);
      const nextReport: MemberReport = {
        ...report,
        teamName: team?.teamName || 'Team',
      };
      return {
        ...current,
        myWork: {
          ...current.myWork,
          reports: [nextReport, ...current.myWork.reports],
        },
      };
    });
  }

  async function respondOffer(offer: MemberOffer, action: 'accept' | 'decline') {
    const res = await authedSend<{ error?: string }>(
      `/api/teams/${offer.teamId}/offers/${offer.id}`,
      'POST',
      { action }
    );
    if (!res.ok) throw new Error(plainError(res.data.error, 'Could not answer this task offer. Try again.'));
    setHome((current) => {
      if (!current?.myWork) return current;
      return {
        ...current,
        myWork: {
          ...current.myWork,
          offers: current.myWork.offers.filter((row) => row.id !== offer.id),
        },
      };
    });
  }

  return (
    <div className="teams-home__board" data-testid="member-team-home">
      <header className="teams-home__hero">
        <p className="teams-home__kicker">Your team work</p>
        <h1 className="teams-home__title">{teamNames}</h1>
        <p className="teams-home__meta">
          Work your team gave you. Mark it done and report back. You cannot change the plan.
        </p>
      </header>

      {pendingOffers.length > 0 ? (
        <section className="teams-home__section" aria-labelledby="member-offers-heading">
          <h2 id="member-offers-heading" className="teams-home__section-heading">
            Task offers for you
          </h2>
          <ul className="teams-home__list">
            {pendingOffers.map((offer) => (
              <MemberOfferView key={offer.id} offer={offer} onResponded={respondOffer} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="teams-home__section" aria-labelledby="member-work-heading">
        <h2 id="member-work-heading" className="teams-home__section-heading">
          Jobs and meetings for you
        </h2>
        {openAssignments.length === 0 ? (
          <p className="teams-home__empty">No team work for you yet. Your team manager can give you a job or meeting.</p>
        ) : (
          <ul className="teams-home__list">
            {openAssignments.map((assignment) => (
              <MemberWorkCard
                key={assignment.id}
                userId={userId}
                assignment={assignment}
                reports={work.reports}
                onReportSaved={saveReport}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="teams-home__section" aria-labelledby="member-reports-heading">
        <h2 id="member-reports-heading" className="teams-home__section-heading">
          Your reports
        </h2>
        {work.reports.length === 0 ? (
          <p className="teams-home__empty">No reports yet. Tap Report back on a job or meeting to send one.</p>
        ) : (
          <ul className="teams-home__list">
            {work.reports.map((report) => (
              <li key={report.id} className="teams-home__report">
                <div className="teams-home__report-head">
                  <strong>{report.assignmentTitle}</strong>
                  <span
                    className={`teams-home__chip teams-home__chip--${report.status}`}
                  >
                    {report.statusLabel}
                  </span>
                </div>
                {report.note ? <p className="teams-home__report-note">{report.note}</p> : null}
                <ReportPhoto report={report} />
                <span className="teams-home__report-time">
                  {shortDate(report.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function TeamHomeView() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const [home, setHome] = useState<TeamHome | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await authedGet<DashboardResponse>('/api/teams/dashboard');
      if (!res.ok) {
        setError(plainError(res.data.error, 'Could not load your teams. Try again.'));
        return;
      }
      setHome(res.data);
    } catch {
      setError('Could not load your teams.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mode = home?.mode ?? null;
  const title = useMemo(() => {
    if (mode === 'dashboard') return 'Team dashboard';
    if (mode === 'member') return 'Your team work';
    return 'Teams';
  }, [mode]);

  if (loading) {
    return (
      <div className="teams-home">
        <InstrumentLoadingState label="Loading teams" rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="teams-home">
        <p className="teams-home__error" role="alert">
          {error}
        </p>
        <button type="button" className="btn btn-steel" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }

  if (!home || home.mode === 'none') {
    return (
      <div className="teams-home">
        <header className="teams-home__hero">
          <h1 className="teams-home__title">No team yet</h1>
          <p className="teams-home__meta">
            You do not own or belong to a team. The Teams tab stays hidden.
          </p>
        </header>
        <Link href="/account" className="teams-home__setup-link">
          Go to Account to create or join a team
        </Link>
      </div>
    );
  }

  return (
    <div className="teams-home" aria-label={title}>
      {home.mode === 'dashboard' ? (
        home.boards.map((board) => <TeamBoardView key={board.teamId} board={board} />)
      ) : (
        <MemberHomeView home={home} userId={userId} setHome={setHome} />
      )}
    </div>
  );
}
