'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AppHeader from '@/components/AppHeader';
import HelpTabs from '@/components/help/HelpTabs';
import { useHelpProgress } from '@/hooks/useHelpProgress';
import { supabase } from '@/lib/supabaseClient';
import { orderedTutorialsForTrade, tutorials } from '@/lib/help/tutorials';
import { overallProgress, tutorialStepCounts } from '@/lib/help/progress';

export default function HelpPage() {
  const { progress, ready, error } = useHelpProgress();
  const [orderedTutorials, setOrderedTutorials] = useState(tutorials);
  const overall = overallProgress(progress);
  const percent = overall.percent;

  // Order the tutorials from the trade picked in the welcome setup. A missing
  // answer or an old account keeps the default order.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const userId = sessionData.session?.user?.id;
        if (!userId) return;
        const { data } = await supabase
          .from('user_settings')
          .select('onboarding_answers')
          .eq('user_id', userId)
          .maybeSingle();
        const trade = (data?.onboarding_answers as { trade?: string } | null)?.trade ?? null;
        if (!cancelled) setOrderedTutorials(orderedTutorialsForTrade(trade));
      } catch {
        // Keep the default order if settings cannot be read.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="app-shell help-page">
      <AppHeader title="Help" utilityDoneHref="/" utilityDoneLabel="Close" />
      <HelpTabs />

      <header className="help-hero">
        <p className="help-hero__kicker">Help</p>
        <h1 className="help-hero__title">Learn it by doing it.</h1>
        <p className="help-hero__read">
          Short walkthroughs written as a normal trade day. Open a tutorial, tap Try it on a
          step, and the real screen opens in Dokkit. Come back when you are done.
        </p>
        <div className="help-progress" aria-label="Overall tutorial progress">
          <div className="help-progress__row">
            <span className="help-progress__label">
              {ready
                ? `${overall.doneSteps} of ${overall.totalSteps} steps done`
                : 'Loading progress…'}
            </span>
            {overall.completedTutorials > 0 ? (
              <span className="help-progress__complete">
                {overall.completedTutorials} of {overall.totalTutorials} tutorials done
              </span>
            ) : null}
          </div>
          <div
            className="help-meter"
            role="progressbar"
            aria-label="Steps done across all tutorials"
            aria-valuemin={0}
            aria-valuemax={overall.totalSteps}
            aria-valuenow={overall.doneSteps}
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

      <h2 className="help-section-title">Tutorials</h2>
      <ul className="help-tutorial-list">
        {orderedTutorials.map((tutorial) => {
          const counts = tutorialStepCounts(tutorial, progress);
          return (
            <li key={tutorial.slug}>
              <Link
                href={`/help/tutorials/${tutorial.slug}`}
                className={`help-tutorial-card${counts.complete ? ' is-done' : ''}`}
              >
                <div className="help-tutorial-card__top">
                  <span className="help-tutorial-card__number">Tutorial {tutorial.number}</span>
                  <span className="help-tutorial-card__meta">
                    {counts.done} of {counts.total} steps
                  </span>
                </div>
                <h3 className="help-tutorial-card__title">{tutorial.title}</h3>
                <p className="help-tutorial-card__promise">{tutorial.promise}</p>
                <div className="help-tutorial-card__foot">
                  <span>{tutorial.minutes} min</span>
                  {counts.complete ? (
                    <span className="help-tutorial-card__done">
                      <span aria-hidden="true">✓</span> Done
                    </span>
                  ) : (
                    <span className="help-tutorial-card__open">Open tutorial →</span>
                  )}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <section className="help-panel help-more" aria-label="More help">
        <h2 className="help-panel__title">Need something else?</h2>
        <p className="help-panel__text">
          Check quick answers in the FAQ, or send feedback, a bug or an idea straight to the
          support inbox.
        </p>
        <div className="help-more__links">
          <Link href="/help/faq" className="btn btn-ghost">
            Read the FAQ
          </Link>
          <Link href="/help/contact" className="btn btn-ghost">
            Contact us
          </Link>
        </div>
      </section>
    </div>
  );
}
