'use client';

import { useCallback, useEffect, useState } from 'react';
import { authedGet, authedSend } from '@/lib/authedFetch';
import type { TeamMemberDetail } from '@/lib/teams/readModel';
import type { TaskOfferView } from '@/lib/teams/taskOffers';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { SkeletonSwap } from '@/lib/ui/motion';

type OffersResponse = {
  incoming?: TaskOfferView[];
  sent?: TaskOfferView[];
  error?: string;
};
type OfferResponse = { offer?: TaskOfferView; taskId?: string; error?: string };

function nameText(person: {
  displayName: string | null;
  email: string | null;
}): string {
  return person.displayName || person.email || 'Teammate';
}

function offerName(offer: TaskOfferView, side: 'from' | 'to'): string {
  const name = side === 'from' ? offer.createdByName : offer.targetName;
  return name || 'a teammate';
}

/**
 * Task offers on the team screen: a manager offers a task, and the person it
 * was offered to accepts or declines it. Accepting adds the task to the
 * person's own list; nothing is added before that.
 */
export default function TaskOffersCard({
  teamId,
  viewerId,
  canManage,
  members,
}: {
  teamId: string;
  viewerId: string | null;
  canManage: boolean;
  members: TeamMemberDetail[];
}) {
  const [incoming, setIncoming] = useState<TaskOfferView[]>([]);
  const [sent, setSent] = useState<TaskOfferView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [target, setTarget] = useState('');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await authedGet<OffersResponse>(
        `/api/teams/${teamId}/offers`
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not load task offers.');
        return;
      }
      setIncoming(res.data.incoming ?? []);
      setSent(res.data.sent ?? []);
    } catch {
      setError('Could not load task offers.');
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  const teammates = members.filter(
    (member) => !member.isViewer && member.userId !== viewerId
  );

  async function offer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formBusy || !target || !title.trim()) return;
    setFormBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<OfferResponse>(
        `/api/teams/${teamId}/offers`,
        'POST',
        {
          targetUserId: target,
          title: title.trim(),
          notes: notes.trim() || null,
          suggestedMins: minutes.trim() === '' ? null : Number(minutes),
        }
      );
      if (!res.ok || !res.data.offer) {
        setError(res.data.error || 'Could not offer this task.');
        return;
      }
      setTitle('');
      setMinutes('');
      setNotes('');
      setNotice(
        `Task offered to ${res.data.offer.targetName || 'your teammate'}.`
      );
      await load();
    } catch {
      setError('Could not offer this task.');
    } finally {
      setFormBusy(false);
    }
  }

  async function answer(offerRow: TaskOfferView, action: 'accept' | 'decline') {
    setBusyId(offerRow.id);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<OfferResponse>(
        `/api/teams/${teamId}/offers/${offerRow.id}`,
        'POST',
        { action }
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not answer this offer.');
        return;
      }
      setNotice(
        action === 'accept'
          ? 'Task added to your list.'
          : 'Task offer declined.'
      );
      await load();
    } catch {
      setError('Could not answer this offer.');
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(offerRow: TaskOfferView) {
    setBusyId(offerRow.id);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<OfferResponse>(
        `/api/teams/${teamId}/offers/${offerRow.id}`,
        'DELETE'
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not cancel this offer.');
        return;
      }
      setNotice('Task offer cancelled.');
      await load();
    } catch {
      setError('Could not cancel this offer.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="account-card team-card">
      <h2 className="account-card-heading">Task offers</h2>

      {notice ? (
        <p className="team-notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="team-error" role="alert">
          {error}
        </p>
      ) : null}

      {canManage && teammates.length > 0 ? (
        <form className="team-invite-form team-offer-form" onSubmit={offer}>
          <label className="team-field team-field--role">
            <span>Teammate</span>
            <select
              className="team-input"
              value={target}
              required
              disabled={formBusy}
              onChange={(event) => setTarget(event.target.value)}
            >
              <option value="">Choose</option>
              {teammates.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {nameText(member)}
                </option>
              ))}
            </select>
          </label>
          <label className="team-field">
            <span>Task</span>
            <input
              className="team-input"
              value={title}
              required
              maxLength={140}
              placeholder="What should they do?"
              disabled={formBusy}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="team-field team-field--role">
            <span>Minutes</span>
            <input
              className="team-input"
              type="number"
              min={0}
              max={1440}
              step={5}
              value={minutes}
              placeholder="15"
              disabled={formBusy}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
          <label className="team-field">
            <span>Notes (optional)</span>
            <input
              className="team-input"
              value={notes}
              maxLength={2000}
              placeholder="Anything they should know"
              disabled={formBusy}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="btn btn-steel team-invite-submit"
            disabled={formBusy || !target || !title.trim()}
          >
            {formBusy ? 'Sending…' : 'Offer task'}
          </button>
        </form>
      ) : null}

      <SkeletonSwap loading={loading} label="Loading task offers" skeleton={<InstrumentLoadingState label="Loading task offers" variant="panel" rows={3} />}>
        <>
          <h3 className="team-offer-heading">For you</h3>
          {incoming.length === 0 ? (
            <p className="team-empty">No tasks offered to you.</p>
          ) : (
            <ul className="team-member-list">
              {incoming.map((offerRow) => (
                <li key={offerRow.id} className="team-member">
                  <div className="team-member-main">
                    <strong className="team-member-name">
                      {offerRow.title}
                    </strong>
                    <span className="team-member-email">
                      From {offerName(offerRow, 'from')}
                      {offerRow.suggestedMins != null
                        ? ` · ${offerRow.suggestedMins} min`
                        : ''}
                      {offerRow.notes ? ` · ${offerRow.notes}` : ''}
                    </span>
                  </div>
                  <div className="team-member-side">
                    <span className="team-member-role">
                      {offerRow.statusLabel}
                    </span>
                    {offerRow.status === 'pending' ? (
                      <div className="team-member-actions">
                        <button
                          type="button"
                          className="team-action"
                          disabled={busyId !== null}
                          onClick={() => answer(offerRow, 'accept')}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="team-action team-action-danger"
                          disabled={busyId !== null}
                          onClick={() => answer(offerRow, 'decline')}
                        >
                          Decline
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3 className="team-offer-heading">You sent</h3>
          {sent.length === 0 ? (
            <p className="team-empty">You have not offered a task yet.</p>
          ) : (
            <ul className="team-member-list">
              {sent.map((offerRow) => (
                <li key={offerRow.id} className="team-member">
                  <div className="team-member-main">
                    <strong className="team-member-name">
                      {offerRow.title}
                    </strong>
                    <span className="team-member-email">
                      To {offerName(offerRow, 'to')}
                      {offerRow.suggestedMins != null
                        ? ` · ${offerRow.suggestedMins} min`
                        : ''}
                    </span>
                  </div>
                  <div className="team-member-side">
                    <span className="team-member-role">
                      {offerRow.statusLabel}
                    </span>
                    {offerRow.status === 'pending' ? (
                      <div className="team-member-actions">
                        <button
                          type="button"
                          className="team-action team-action-danger"
                          disabled={busyId !== null}
                          onClick={() => cancel(offerRow)}
                        >
                          Cancel offer
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      </SkeletonSwap>
    </section>
  );
}
