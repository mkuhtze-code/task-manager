'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AppHeader from '@/components/AppHeader';
import HelpTabs from '@/components/help/HelpTabs';
import { useHelpProgress } from '@/hooks/useHelpProgress';
import {
  getTutorial,
  getTutorialNeighbours,
  type TutorialStep,
} from '@/lib/help/tutorials';
import { tutorialStepCounts } from '@/lib/help/progress';
import { clearTutorialIntent, setTutorialIntent } from '@/lib/help/activity';
import { getWalkthroughStep, withWalkthroughParams } from '@/lib/help/walkthrough';

function StepStatusMark({ done }: { done: boolean }) {
  if (!done) return null;
  return (
    <span className="help-step__badge">
      <span aria-hidden="true">✓</span> Done
    </span>
  );
}

export default function TutorialDetail({ slug }: { slug: string }) {
  const router = useRouter();
  const tutorial = getTutorial(slug);
  const neighbours = useMemo(() => getTutorialNeighbours(slug), [slug]);
  const { progress, ready, error, setStepDone } = useHelpProgress();
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});

  // Jump back to the exact step when returning from Try it.
  useEffect(() => {
    if (!tutorial || typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!hash.startsWith('#step-')) return;
    const frame = requestAnimationFrame(() => {
      const node = document.querySelector<HTMLElement>(hash);
      node?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [tutorial]);

  if (!tutorial) {
    return (
      <div className="app-shell help-page">
        <AppHeader title="Help" utilityDoneHref="/" utilityDoneLabel="Close" />
        <HelpTabs />
        <section className="help-hero">
          <h1 className="help-hero__title">Tutorial not found</h1>
          <p className="help-hero__read">Pick one of the short tutorials from the Help list.</p>
          <Link href="/help" className="btn btn-steel help-hero__action">
            All tutorials
          </Link>
        </section>
      </div>
    );
  }

  const counts = tutorialStepCounts(tutorial, progress);
  const percent = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;

  function tryIt(step: TutorialStep) {
    if (step.detect) {
      setTutorialIntent({ slug: tutorial!.slug, stepId: step.id, kind: step.detect });
    } else {
      clearTutorialIntent();
    }
    // Launch the guided walkthrough on the screen and state its step names.
    const spec = getWalkthroughStep(tutorial!.slug, step.id);
    router.push(withWalkthroughParams(spec?.href ?? step.tryIt.href, tutorial!.slug, step.id));
  }

  async function toggleStep(step: TutorialStep, done: boolean) {
    setBusyStep(step.id);
    await setStepDone(tutorial!.slug, step.id, done);
    setBusyStep(null);
    if (done) {
      setSkipped((current) => {
        if (!current[step.id]) return current;
        const next = { ...current };
        delete next[step.id];
        return next;
      });
    }
  }

  return (
    <div className="app-shell help-page">
      <AppHeader title="Help" utilityDoneHref="/" utilityDoneLabel="Close" />
      <HelpTabs />

      <p className="help-crumbs">
        <Link href="/help" className="help-crumbs__link">
          ← All tutorials
        </Link>
      </p>

      <header className="help-hero help-tutorial-hero">
        <p className="help-hero__kicker">
          Tutorial {tutorial.number} · {tutorial.minutes} min
        </p>
        <h1 className="help-hero__title">{tutorial.title}</h1>
        <p className="help-hero__read">{tutorial.promise}</p>
        <p className="help-hero__when">
          <strong>When it helps:</strong> {tutorial.when}
        </p>
        <p className="help-hero__intro">{tutorial.intro}</p>
        <div className="help-progress" aria-label="Tutorial progress">
          <div className="help-progress__row">
            <span className="help-progress__label">
              {ready ? `${counts.done} of ${counts.total} steps done` : 'Loading progress…'}
            </span>
            {counts.complete ? (
              <span className="help-progress__complete">
                <span aria-hidden="true">✓</span> Tutorial done
              </span>
            ) : null}
          </div>
          <div
            className="help-meter"
            role="progressbar"
            aria-label="Steps done in this tutorial"
            aria-valuemin={0}
            aria-valuemax={counts.total}
            aria-valuenow={counts.done}
          >
            <span className="help-meter__fill" style={{ width: `${percent}%` }} />
          </div>
        </div>
      </header>

      {error ? (
        <p className="help-alert" role="alert">
          {error}
        </p>
      ) : null}

      <ol className="help-steps">
        {tutorial.steps.map((step, index) => {
          const done = progress[tutorial.slug]?.[step.id] === true;
          const isSkipped = Boolean(skipped[step.id]) && !done;
          const saving = busyStep === step.id;
          return (
            <li
              key={step.id}
              id={`step-${step.id}`}
              className={`help-step${done ? ' is-done' : ''}${isSkipped ? ' is-skipped' : ''}`}
            >
              <div className="help-step__head">
                <span className="help-step__number" aria-hidden="true">
                  {index + 1}
                </span>
                <h2 className="help-step__title">{step.title}</h2>
                <StepStatusMark done={done} />
              </div>
              <p className="help-step__body">{step.body}</p>
              <div className="help-step__actions">
                <button
                  type="button"
                  className="btn btn-steel help-step__try"
                  onClick={() => tryIt(step)}
                >
                  Try it
                </button>
                <button
                  type="button"
                  className="btn btn-ghost help-step__tick"
                  aria-pressed={done}
                  disabled={!ready || saving}
                  onClick={() => void toggleStep(step, !done)}
                >
                  {saving ? 'Saving…' : done ? 'Done ✓' : 'Mark done'}
                </button>
                <button
                  type="button"
                  className="help-step__skip"
                  aria-pressed={isSkipped}
                  onClick={() =>
                    setSkipped((current) => ({ ...current, [step.id]: !current[step.id] }))
                  }
                >
                  {isSkipped ? 'Undo skip' : 'Skip step'}
                </button>
              </div>
              {isSkipped ? (
                <p className="help-step__skipped">
                  Skipped. You can come back to this step any time.
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>

      {tutorial.statusLines?.length ? (
        <section className="help-panel" aria-labelledby="help-status-lines-title">
          <h2 className="help-panel__title" id="help-status-lines-title">
            What the status line means
          </h2>
          <dl className="help-status-lines">
            {tutorial.statusLines.map((item) => (
              <div key={item.line} className="help-status-lines__row">
                <dt>{item.line}</dt>
                <dd>{item.meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      <section className="help-panel help-tip" aria-label="Tip">
        <p className="help-panel__kicker">Tip</p>
        <p className="help-panel__text">{tutorial.tip}</p>
      </section>

      <div className="help-tutorial-footer">
        <Link href="/" className="btn btn-steel help-tutorial-footer__finish">
          Finish tutorial
        </Link>
        <Link href="/help" className="btn btn-ghost help-tutorial-footer__back">
          Back to Help
        </Link>
      </div>

      {neighbours.previous || neighbours.next ? (
        <nav className="help-neighbours" aria-label="More tutorials">
          {neighbours.previous ? (
            <Link
              href={`/help/tutorials/${neighbours.previous.slug}`}
              className="help-neighbours__link"
            >
              <span className="help-neighbours__kicker">Previous</span>
              <span>{neighbours.previous.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {neighbours.next ? (
            <Link
              href={`/help/tutorials/${neighbours.next.slug}`}
              className="help-neighbours__link help-neighbours__link--next"
            >
              <span className="help-neighbours__kicker">Next</span>
              <span>{neighbours.next.title}</span>
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
