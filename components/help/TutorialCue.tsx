'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getTutorialStep } from '@/lib/help/tutorials';
import { HELP_ACTIVITY_EVENT } from '@/lib/help/activity';

type CueState = {
  slug: string;
  stepId: string;
  title: string;
  hint: string;
};

function readCueFromLocation(): CueState | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  // The guided walkthrough overlay owns the screen while it is active.
  if (params.get('walkthrough')) return null;
  const raw = params.get('coach');
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const slug = raw.slice(0, dot);
  const stepId = raw.slice(dot + 1);
  const step = getTutorialStep(slug, stepId);
  if (!step) return null;
  return { slug, stepId, title: step.title, hint: step.tryIt.hint };
}

/**
 * A quiet in-app cue that points at the real screen while a tutorial step is
 * open. It sits above page content, never covers the controls, and can be
 * dismissed. On Help itself it is hidden.
 */
export default function TutorialCue() {
  const pathname = usePathname() || '/';
  const [cue, setCue] = useState<CueState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (pathname.startsWith('/help')) {
      setCue(null);
      return;
    }
    setCue(readCueFromLocation());
    setDismissed(false);
    setDone(false);
  }, [pathname]);

  useEffect(() => {
    function onActivity(event: Event) {
      const detail = (event as CustomEvent<{ recorded?: boolean }>).detail;
      if (detail?.recorded) setDone(true);
    }
    window.addEventListener(HELP_ACTIVITY_EVENT, onActivity);
    return () => window.removeEventListener(HELP_ACTIVITY_EVENT, onActivity);
  }, []);

  if (!cue || dismissed) return null;

  return (
    <aside className="help-cue" aria-label="Tutorial step">
      <div className="help-cue__copy">
        <p className="help-cue__kicker">Tutorial step</p>
        <p className="help-cue__title">{cue.title}</p>
        <p className="help-cue__hint" role="status">
          {done ? 'Step done. Go back to the tutorial to see it ticked.' : cue.hint}
        </p>
      </div>
      <div className="help-cue__actions">
        <Link
          href={`/help/tutorials/${cue.slug}#step-${cue.stepId}`}
          className="btn btn-steel help-cue__back"
        >
          Back to tutorial
        </Link>
        <button
          type="button"
          className="help-cue__dismiss"
          aria-label="Hide tutorial cue"
          onClick={() => setDismissed(true)}
        >
          ×
        </button>
      </div>
    </aside>
  );
}
