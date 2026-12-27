'use client';

import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { TodayDayObject } from '@/components/today/TodayDayObject';
import TodayContextPane from '@/components/today/TodayContextPane';
import { useSurfaceTransitionAssessment } from '@/hooks/useSurfaceTransitionAssessment';
import TravelDisruptionSignals from '@/components/transitions/TravelDisruptionSignals';
import { commitmentKindLabel } from '@/lib/commitments/project';
import { PopNumber, RollingLabel, StateSwap } from '@/lib/ui/motion';
import { authedFetch, authedSend } from '@/lib/authedFetch';
import { waitDisplayTitle, type WaitingItem, type WaitingOnResult } from '@/lib/intelligence/waitingOn';

type TodayLiveShellProps = ComponentProps<typeof TodayDayObject> & {
  travelRegimeLabel?: string | null;
  travelTripId?: string | null;
  travelTripName?: string | null;
  waitingOn?: WaitingOnResult | null;
};

function waitAgeLabel(item: WaitingItem): string {
  if (item.openDays != null && item.openDays >= 0) {
    if (item.openDays === 0) return 'today';
    return item.openDays === 1 ? '1 day' : `${item.openDays} days`;
  }
  if (!item.sinceDate || !/^since\s+/i.test(item.sinceLabel)) return '';
  return item.sinceLabel.replace(/^since\s+/i, '');
}

function waitReasonLine(item: WaitingItem): string {
  const who = item.waitingOn.trim() || item.person?.name?.trim() || 'someone';
  const age = waitAgeLabel(item);
  const parts = [`Waiting on ${who}`];
  if (age) parts.push(age);
  if (item.late) parts.push('longer than usual');
  return parts.join(' · ');
}

function waitDraftText(item: WaitingItem): string | null {
  const followUp = item.followUp;
  if (!followUp) return null;
  if (followUp.kind === 'email') return `Subject: ${followUp.subject}\n\n${followUp.body}`;
  if (followUp.kind === 'message') return followUp.text;
  if (followUp.kind === 'call') return followUp.callText;
  if (followUp.kind === 'meeting') return followUp.meetingText;
  return followUp.taskText;
}

function waitCopyLabel(item: WaitingItem): string {
  if (item.followUp?.kind === 'message') return 'Copy message';
  if (item.followUp?.kind === 'email') return 'Copy email';
  return 'Copy suggestion';
}

function waitSourceLink(item: WaitingItem): { href: string; label: string } | null {
  if (!item.sourceId) return null;
  if (item.sourceType === 'job') return { href: `/jobs/${item.sourceId}`, label: 'Open job' };
  if (item.sourceType === 'meeting') return { href: `/meetings/${item.sourceId}`, label: 'Open meeting' };
  return null;
}

/**
 * The live Today primary scroll has one composition: optional trip context,
 * followed by the single day figure. Details, capture and review are overlays
 * owned by TodayPage and are intentionally not siblings in this scroll story.
 */
export function TodayLiveShell({
  travelRegimeLabel,
  travelTripId,
  travelTripName,
  waitingOn,
  ...dayObjectProps
}: TodayLiveShellProps) {
  const transitionContext = useSurfaceTransitionAssessment(null, true);
  const askSuggestion = waitingOn?.askSuggestion ?? null;
  const [hiddenAskId, setHiddenAskId] = useState<string | null>(null);
  const markedSeenRef = useRef<string | null>(null);
  const [dismissedWaitIds, setDismissedWaitIds] = useState<Set<string>>(new Set());
  const [busyWaitId, setBusyWaitId] = useState<string | null>(null);
  const [copiedWaitId, setCopiedWaitId] = useState<string | null>(null);
  const [waitNotice, setWaitNotice] = useState<string | null>(null);
  // Record that the one suggestion reached Today, so it is shown once and
  // not every day. This only updates a receipt; nothing is sent.
  useEffect(() => {
    if (!askSuggestion || markedSeenRef.current === askSuggestion.waitId) return;
    markedSeenRef.current = askSuggestion.waitId;
    void authedFetch('/api/waits/ask-window', { waitId: askSuggestion.waitId, action: 'seen' }).catch(() => {});
  }, [askSuggestion]);
  const confirmAskWindow = async () => {
    if (!askSuggestion) return;
    setHiddenAskId(askSuggestion.waitId);
    try {
      await authedFetch('/api/waits/ask-window', { waitId: askSuggestion.waitId, action: 'confirm' });
    } catch {
      // Confirmation is a local acknowledgement too; nothing is sent.
    }
  };
  // The desktop header already names the next commitment under "Next up".
  // This line belongs to the mobile layout, where the header does not.
  const nextCommitment = useMemo(() => {
    if (dayObjectProps.isDesktop) return null;
    const nowMs = Date.now();
    const upcoming = (dayObjectProps.commitments ?? [])
      .filter((item) => !item.all_day && item.timeLabel !== 'No fixed time' && new Date(item.end_at).getTime() > nowMs)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
    return upcoming[0] ?? null;
  }, [dayObjectProps.isDesktop, dayObjectProps.commitments]);

  const visibleWaits = useMemo(
    () => (waitingOn?.items ?? []).filter((item) => !dismissedWaitIds.has(item.id)),
    [waitingOn, dismissedWaitIds],
  );
  const shownWaits = visibleWaits.slice(0, 3);

  const dismissWait = (id: string) => {
    setDismissedWaitIds((current) => new Set(current).add(id));
  };

  const markWaitDone = async (item: WaitingItem) => {
    if (!item.recorded) return;
    setBusyWaitId(item.id);
    setWaitNotice(null);
    try {
      const result = await authedSend<{ error?: string }>(
        `/api/waits/${encodeURIComponent(item.id)}`,
        'PATCH',
        { resolved: true },
      );
      if (result.ok) dismissWait(item.id);
      else setWaitNotice(result.data?.error || 'Could not close this wait. Try again.');
    } catch {
      setWaitNotice('Could not close this wait. Try again.');
    } finally {
      setBusyWaitId(null);
    }
  };

  const addWaitTask = async (item: WaitingItem) => {
    setBusyWaitId(item.id);
    setWaitNotice(null);
    try {
      const result = await authedSend<{ error?: string }>(
        `/api/waits/${encodeURIComponent(item.id)}/confirm-follow-up`,
        'POST',
        { confirmed: true },
      );
      if (result.ok) setWaitNotice('Follow-up task added.');
      else setWaitNotice(result.data?.error || 'Could not add the follow-up task.');
    } catch {
      setWaitNotice('Could not add the follow-up task.');
    } finally {
      setBusyWaitId(null);
    }
  };

  const copyWaitDraft = async (item: WaitingItem) => {
    const text = waitDraftText(item);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWaitId(item.id);
      window.setTimeout(() => setCopiedWaitId((current) => current === item.id ? null : current), 2000);
    } catch {
      setWaitNotice('Could not copy the draft. Select the text and copy it.');
    }
  };

  const content = (
    <>
      {travelRegimeLabel && travelTripId && travelTripName ? (
        <div className="today-travel-regime ins-today-instrument__regime" role="status">
          <span>{travelRegimeLabel}</span>{' '}
          <Link href={`/travel/${travelTripId}`} aria-label={`Open trip: ${travelTripName}`}>
            {travelTripName} →
          </Link>
        </div>
      ) : null}
      {nextCommitment ? (
        <div className="today-next-commitment" data-kind={nextCommitment.commitmentType ?? 'meeting'}>
          <span className="today-next-commitment__label">Next</span>
          {nextCommitment.href
            ? <Link href={nextCommitment.href}><strong><StateSwap swapKey={nextCommitment.title}>{nextCommitment.title}</StateSwap></strong></Link>
            : <strong><StateSwap swapKey={nextCommitment.title}>{nextCommitment.title}</StateSwap></strong>}
          <small>
            {new Date(nextCommitment.start_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            {' · '}{commitmentKindLabel(nextCommitment.commitmentType)}
            {nextCommitment.jobLabel ? ` · ${nextCommitment.jobLabel}` : ''}
          </small>
        </div>
      ) : null}
      {transitionContext.assessment?.disruptions?.length ? <TravelDisruptionSignals signals={transitionContext.assessment.disruptions} compact /> : null}
      {shownWaits.length > 0 ? (
        <section className="today-waiting" aria-labelledby="today-waiting-title" data-testid="today-waiting">
          <header className="today-waiting__header">
            <div className="today-waiting__heading-group">
              <h2 id="today-waiting-title" className="today-waiting__heading">Waiting on</h2>
              <PopNumber className="today-waiting__count" value={visibleWaits.length} />
            </div>
            <Link href="/waiting" className="today-waiting__all">All waits</Link>
          </header>
          <ul className="today-waiting__list">
            {shownWaits.map((item) => {
              const title = waitDisplayTitle(item.title);
              const source = waitSourceLink(item);
              const busy = busyWaitId === item.id;
              const draftText = waitDraftText(item);
              return (
                <li key={item.id} className="today-waiting__item" data-testid="today-waiting-card">
                  <article className="today-waiting__card">
                    <h3 className="today-waiting__title">{title}</h3>
                    <p className="today-waiting__reason">{waitReasonLine(item)}</p>
                    <div className="today-waiting__actions">
                      {item.recorded && item.followUp?.kind === 'task' ? (
                        <button
                          type="button"
                          className="today-waiting__action today-waiting__action--primary"
                          onClick={() => void addWaitTask(item)}
                          disabled={busy}
                        >
                          {busy ? 'Adding…' : <RollingLabel label="Add task" />}
                        </button>
                      ) : null}
                      {draftText && item.followUp?.kind !== 'task' ? (
                        <button
                          type="button"
                          className="today-waiting__action"
                          onClick={() => void copyWaitDraft(item)}
                          disabled={busy}
                        >
                          {copiedWaitId === item.id ? 'Copied' : waitCopyLabel(item)}
                        </button>
                      ) : null}
                      {source ? (
                        <Link href={source.href} className="today-waiting__action">
                          {source.label}
                        </Link>
                      ) : null}
                      {item.recorded ? (
                        <button
                          type="button"
                          className="today-waiting__action"
                          onClick={() => void markWaitDone(item)}
                          disabled={busy}
                        >
                          {busy ? 'Saving…' : 'Mark done'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="today-waiting__action today-waiting__action--quiet"
                        onClick={() => dismissWait(item.id)}
                        disabled={busy}
                        aria-label={`Dismiss ${title}`}
                      >
                        Dismiss
                      </button>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
          {visibleWaits.length > shownWaits.length ? (
            <Link href="/waiting" className="today-waiting__more">
              See all {visibleWaits.length} waits
            </Link>
          ) : null}
          {waitNotice ? <p className="today-waiting__notice" role="status">{waitNotice}</p> : null}
        </section>
      ) : null}
      <TodayDayObject {...dayObjectProps} />
      {askSuggestion && hiddenAskId !== askSuggestion.waitId ? (
        <section className="today-ask-window" aria-label="Good time to ask" data-testid="today-ask-window">
          <header className="today-ask-window__header">
            <span className="today-ask-window__eyebrow">Good time to ask</span>
            <span className="today-ask-window__when">{askSuggestion.label}</span>
          </header>
          <h2 className="today-ask-window__title">{askSuggestion.ask}</h2>
          <p className="today-ask-window__meta">For {askSuggestion.personName}</p>
          <p className="today-ask-window__why">
            {askSuggestion.reason} You confirm. Nothing is sent.
          </p>
          <div className="today-ask-window__actions">
            <button
              type="button"
              className="today-ask-window__confirm"
              onClick={() => void confirmAskWindow()}
            >
              Confirm window
            </button>
            <button
              type="button"
              className="today-ask-window__dismiss"
              onClick={() => setHiddenAskId(askSuggestion.waitId)}
            >
              Dismiss
            </button>
          </div>
        </section>
      ) : null}
    </>
  );

  return (
    <div className="today-live-shell" data-testid="today-live-shell">
      {dayObjectProps.isDesktop && !dayObjectProps.landscape ? (
        <>
          <div className="today-live-shell__main">{content}</div>
          <TodayContextPane
            rows={dayObjectProps.rowProps.rows}
            commitments={dayObjectProps.commitments}
            nextWork={dayObjectProps.nextWork}
            selectedTaskId={dayObjectProps.focusTaskId ?? null}
            onOpenDetails={dayObjectProps.rowProps.onOpenDetails}
            isLoading={dayObjectProps.isLoading}
          />
        </>
      ) : content}
    </div>
  );
}
