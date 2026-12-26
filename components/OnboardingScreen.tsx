'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { OnboardingAnswers, Trade } from '@/lib/onboardingTypes';
import { TRADES, TRADE_LABELS } from '@/lib/onboardingAnswers';
import { buildStarterPackSpec } from '@/lib/starterPack';
import { profileFromAnswers } from '@/lib/userProfile';
import './onboarding.css';

type Step = 'welcome' | 'trade' | 'samples' | 'capture';

const STAGE_LABELS = ['Welcome', 'Your trade', 'Sample day', 'Add one thing'];

const LOGO = (
  <span className="onboard-brand-mark" aria-hidden="true">
    <svg className="motion-tick" viewBox="0 0 20 20">
      <path d="M4.4 10.6l3.8 3.8 7.4-8.2" />
    </svg>
  </span>
);

export function OnboardingScreen(props: {
  onboardSaving: boolean;
  onboardError?: string;
  onComplete: (answers: OnboardingAnswers, after?: 'capture' | 'help' | 'today') => void;
}) {
  const { onboardSaving, onboardError, onComplete } = props;

  const [step, setStep] = useState<Step>('welcome');
  const [history, setHistory] = useState<Step[]>([]);
  const [trade, setTrade] = useState<Trade | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    titleRef.current?.focus({ preventScroll: true });
  }, [step]);

  // The welcome only asks one question. Every trade answer maps onto the
  // existing trade-owner profile so the planning defaults apply on day one.
  const chosenTrade: Trade = trade ?? 'other';
  const answers: OnboardingAnswers = useMemo(
    () => ({
      role: 'professional',
      workType: 'trades_field',
      trade: chosenTrade,
      carryStyle: 'unsure',
    }),
    [chosenTrade]
  );
  const sampleSpec = useMemo(
    () => buildStarterPackSpec(answers, profileFromAnswers(answers)),
    [answers]
  );

  const stage = step === 'welcome' ? 1 : step === 'trade' ? 2 : step === 'samples' ? 3 : 4;

  function go(next: Step) {
    setHistory((prev) => [...prev, step]);
    setStep(next);
  }

  function goBack() {
    if (history.length === 0) {
      setStep('welcome');
      return;
    }
    const prev = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setStep(prev);
  }

  function chooseTrade(nextTrade: Trade) {
    setTrade(nextTrade);
    go('samples');
  }

  function skipTrade() {
    setTrade('other');
    go('samples');
  }

  function TradeOption(props: { value: Trade; label: string }) {
    const selected = trade === props.value;
    return (
      <button
        type="button"
        className={selected ? 'onboard-choice selected' : 'onboard-choice'}
        onClick={() => chooseTrade(props.value)}
        aria-pressed={selected}
      >
        <span className="onboard-choice__label">{props.label}</span>
        <span className="onboard-choice__tick" aria-hidden="true">
          <svg className="motion-tick" viewBox="0 0 20 20">
            <path d="M4.4 10.6l3.8 3.8 7.4-8.2" />
          </svg>
        </span>
      </button>
    );
  }

  return (
    <div className="auth-shell onboard-shell">
      <div className="auth-card onboard-card">
        <div className="onboard-header">
          {step !== 'welcome' ? (
            <button type="button" className="onboard-back" onClick={goBack} aria-label="Back">
              <span aria-hidden="true">←</span> Back
            </button>
          ) : (
            <span className="auth-eyebrow">Welcome to Dokkit</span>
          )}
          <span className="onboard-step-count">
            Step {stage} of 4
          </span>
        </div>
        <div
          className="onboard-progress"
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={1}
          aria-valuemax={4}
          aria-valuenow={stage}
          aria-valuetext={`Step ${stage} of 4: ${STAGE_LABELS[stage - 1]}`}
        >
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={n <= stage ? 'complete' : ''} />
          ))}
        </div>
        <div className="onboard-stage-label">{STAGE_LABELS[stage - 1]}</div>

        {step === 'welcome' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>
                Your day, out of your head.
              </h1>
              <p className="auth-sub">
                Capture work from the yard. Take a client call. Move the job when the rain
                comes.
              </p>
            </div>
            <ul className="onboard-day-lines" aria-label="What Dokkit is for">
              <li className="onboard-day-line">
                <span className="onboard-day-mark" aria-hidden="true" />
                <span>Works on your phone, in one hand.</span>
              </li>
              <li className="onboard-day-line">
                <span className="onboard-day-mark" aria-hidden="true" />
                <span>Works with no signal. It syncs when bars come back.</span>
              </li>
              <li className="onboard-day-line">
                <span className="onboard-day-mark" aria-hidden="true" />
                <span>Takes about a minute to set up.</span>
              </li>
            </ul>
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              onClick={() => go('trade')}
              disabled={onboardSaving}
            >
              Get started
            </button>
            <button
              type="button"
              className="btn-text onboard-link"
              onClick={() => onComplete(answers, 'today')}
              disabled={onboardSaving}
            >
              Skip setup
            </button>
          </>
        )}

        {step === 'trade' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>
                What trade are you in?
              </h1>
              <p className="auth-sub">
                Dokkit sets up your sample day and Help order from this. You can change it
                later.
              </p>
            </div>
            <div className="onboard-choices" role="group" aria-label="Choose your trade">
              {TRADES.map((value) => (
                <TradeOption key={value} value={value} label={TRADE_LABELS[value]} />
              ))}
            </div>
            <button
              type="button"
              className="btn-text onboard-link"
              onClick={skipTrade}
              disabled={onboardSaving}
            >
              Skip
            </button>
          </>
        )}

        {step === 'samples' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>
                A sample day for {TRADE_LABELS[chosenTrade].toLowerCase()}.
              </h1>
              <p className="auth-sub">
                Change or delete these on Today. They are only examples.
              </p>
            </div>
            <ul className="onboard-samples" aria-label="Sample tasks">
              {sampleSpec.tasks.map((task) => (
                <li className="onboard-sample" key={task.text}>
                  <span className="onboard-day-mark" aria-hidden="true" />
                  <span className="onboard-sample__text">{task.text}</span>
                  <span className="onboard-sample__time">{task.estimateMins} min</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              onClick={() => go('capture')}
              disabled={onboardSaving}
            >
              Continue
            </button>
            <button
              type="button"
              className="btn-text onboard-link"
              onClick={() => go('capture')}
              disabled={onboardSaving}
            >
              Skip
            </button>
          </>
        )}

        {step === 'capture' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>
                Add one real thing.
              </h1>
              <p className="auth-sub">
                Type the next job or callback. Capture takes a few seconds.
              </p>
            </div>
            <p className="onboard-capture-example">
              {LOGO}
              <span>For example: “Call Julian about the quote.”</span>
            </p>
            {onboardError ? (
              <p className="auth-error" role="alert">{onboardError}</p>
            ) : null}
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              onClick={() => onComplete(answers, 'capture')}
              disabled={onboardSaving}
            >
              {onboardSaving ? 'Saving…' : 'Capture one real thing'}
            </button>
            <Link
              href="/help"
              className="btn btn-ghost onboard-secondary"
              onClick={(event) => {
                event.preventDefault();
                if (!onboardSaving) onComplete(answers, 'help');
              }}
            >
              Open Help tutorials
            </Link>
            <button
              type="button"
              className="btn-text onboard-link"
              onClick={() => onComplete(answers, 'today')}
              disabled={onboardSaving}
            >
              Skip to Today
            </button>
          </>
        )}
      </div>
    </div>
  );
}
