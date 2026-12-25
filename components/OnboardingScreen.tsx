'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { DAY_OPTIONS } from '@/lib/taskTypes';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import type {
  CarryStyle,
  DayEater,
  DayFeel,
  DayShape,
  HelpWith,
  OnboardingAnswers,
  ProfessionalWorkType,
  StudentLevel,
  StudentPressure,
  UserRole,
} from '@/lib/onboardingTypes';
import {
  getOnboardingDefaults,
  getOnboardingHeadline,
} from '@/lib/onboardingDefaults';
import { describeOnboardingAnswers } from '@/lib/onboardingAnswers';
import './onboarding.css';

type Step =
  | 'role'
  | 'fast_track'
  | 'professional_work'
  | 'professional_day'
  | 'professional_eaters'
  | 'student_level'
  | 'student_pressures'
  | 'student_fixed'
  | 'knowledge_day'
  | 'knowledge_help'
  | 'carry'
  | 'hours'
  | 'summary';

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'professional', label: 'Professional, self-employed or field work' },
  { value: 'student', label: 'Student' },
  { value: 'knowledge_worker', label: 'Office or remote work' },
  { value: 'personal', label: 'My own tasks and life' },
  { value: 'other', label: 'Something else' },
];

const WORK_TYPE_OPTIONS: { value: ProfessionalWorkType; label: string }[] = [
  { value: 'trades_field', label: 'Trades, building or field service' },
  { value: 'client_services', label: 'Client work or consulting' },
  { value: 'creative', label: 'Creative or production' },
  { value: 'operations', label: 'Operations or delivery' },
  { value: 'other_professional', label: 'Other professional work' },
];

const DAY_SHAPE_OPTIONS: { value: DayShape; label: string }[] = [
  { value: 'mostly_on_the_move', label: 'Mostly on the move' },
  { value: 'mix_base_and_sites', label: 'Base and sites' },
  { value: 'one_location_interruptions', label: 'One place, many interruptions' },
  { value: 'fairly_structured', label: 'Fairly structured, still shifts' },
  { value: 'other', label: 'Other' },
];

const DAY_EATER_OPTIONS: { value: DayEater; label: string }[] = [
  { value: 'travel', label: 'Travel between places' },
  { value: 'meetings', label: 'Calls and meetings' },
  { value: 'unexpected_jobs', label: 'Unexpected jobs' },
  { value: 'admin', label: 'Admin and follow-ups' },
  { value: 'waiting', label: 'Waiting on others' },
  { value: 'deep_work_interruptions', label: 'Interrupted focus work' },
  { value: 'none', label: 'None of these' },
];

const STUDENT_LEVEL_OPTIONS: { value: StudentLevel; label: string }[] = [
  { value: 'high_school', label: 'High school' },
  { value: 'undergraduate', label: 'Undergraduate' },
  { value: 'postgraduate', label: 'Postgraduate' },
  { value: 'professional_course', label: 'Professional course' },
  { value: 'other', label: 'Other' },
];

const STUDENT_PRESSURE_OPTIONS: { value: StudentPressure; label: string }[] = [
  { value: 'assignments', label: 'Assignments and essays' },
  { value: 'exams', label: 'Exams' },
  { value: 'classes_plus_work', label: 'Classes and part-time work' },
  { value: 'research', label: 'Research or thesis' },
  { value: 'group_projects', label: 'Group projects' },
  { value: 'staying_on_top', label: 'Staying on top of it all' },
];

const DAY_FEEL_OPTIONS: { value: DayFeel; label: string }[] = [
  { value: 'structured_flexible', label: 'Structured, with some flex' },
  { value: 'interrupt_driven', label: 'Interruptions keep changing it' },
  { value: 'project_based', label: 'Longer project work' },
  { value: 'mix', label: 'A mix of fixed and fluid' },
  { value: 'other', label: 'Other' },
];

const HELP_WITH_OPTIONS: { value: HelpWith; label: string }[] = [
  { value: 'mental_load', label: 'Keeping things out of my head' },
  { value: 'what_fits_today', label: 'Seeing what fits today' },
  { value: 'rolling_over', label: 'Stopping endless rollover' },
  { value: 'work_life_balance', label: 'Balancing work and life' },
  { value: 'one_calm_place', label: 'One calm place for everything' },
];

const CARRY_OPTIONS: { value: CarryStyle; label: string }[] = [
  { value: 'mostly_moves', label: 'It usually moves to tomorrow' },
  { value: 'mixed', label: 'Some moves, some must finish today' },
  { value: 'prefer_same_day', label: 'I try hard to finish today' },
  { value: 'unsure', label: 'Not sure yet' },
];

const STAGE_LABELS = ['About you', 'Your day', 'Hours', 'Ready'];

function stageFor(step: Step): number {
  if (step === 'role' || step === 'fast_track') return 1;
  if (step === 'hours') return 3;
  if (step === 'summary') return 4;
  return 2;
}

export function OnboardingScreen(props: {
  workStart: string;
  setWorkStart: (v: string) => void;
  workEnd: string;
  setWorkEnd: (v: string) => void;
  workDays: number[];
  onToggleWorkDay: (day: number) => void;
  homeLocation: string;
  setHomeLocation: (value: string) => void;
  onHomeSelected: (result: { formattedAddress: string; lat: number; lng: number }) => void;
  workLocation: string;
  setWorkLocation: (value: string) => void;
  onWorkSelected: (result: { formattedAddress: string; lat: number; lng: number }) => void;
  onboardSaving: boolean;
  onboardError?: string;
  onComplete: (answers: OnboardingAnswers) => void;
}) {
  const {
    workStart, setWorkStart, workEnd, setWorkEnd, workDays, onToggleWorkDay,
    homeLocation, setHomeLocation, onHomeSelected,
    workLocation, setWorkLocation, onWorkSelected,
    onboardSaving, onboardError, onComplete,
  } = props;

  const [step, setStep] = useState<Step>('role');
  const [history, setHistory] = useState<Step[]>([]);
  const [role, setRole] = useState<UserRole | null>(null);
  const [workType, setWorkType] = useState<ProfessionalWorkType | null>(null);
  const [dayShape, setDayShape] = useState<DayShape | null>(null);
  const [dayEaters, setDayEaters] = useState<DayEater[]>([]);
  const [studentLevel, setStudentLevel] = useState<StudentLevel | null>(null);
  const [studentPressures, setStudentPressures] = useState<StudentPressure[]>([]);
  const [hasFixedCommitments, setHasFixedCommitments] = useState<'yes' | 'sometimes' | 'rarely' | null>(null);
  const [dayFeel, setDayFeel] = useState<DayFeel | null>(null);
  const [helpWith, setHelpWith] = useState<HelpWith[]>([]);
  const [carryStyle, setCarryStyle] = useState<CarryStyle | null>(null);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    titleRef.current?.focus({ preventScroll: true });
  }, [step]);

  const answers: OnboardingAnswers | null = useMemo(() => {
    if (!role || !carryStyle) return null;
    return {
      role,
      workType: role === 'professional' ? workType ?? undefined : undefined,
      dayShape: role === 'professional' ? dayShape ?? undefined : undefined,
      dayEaters: role === 'professional' && dayEaters.length ? dayEaters : undefined,
      studentLevel: role === 'student' ? studentLevel ?? undefined : undefined,
      studentPressures: role === 'student' && studentPressures.length ? studentPressures : undefined,
      hasFixedCommitments: role === 'student' ? hasFixedCommitments ?? undefined : undefined,
      dayFeel:
        role === 'knowledge_worker' || role === 'personal'
          ? dayFeel ?? undefined
          : undefined,
      helpWith:
        (role === 'knowledge_worker' || role === 'personal') && helpWith.length
          ? helpWith
          : undefined,
      carryStyle,
    };
  }, [
    role, workType, dayShape, dayEaters, studentLevel, studentPressures,
    hasFixedCommitments, dayFeel, helpWith, carryStyle,
  ]);

  const defaults = answers ? getOnboardingDefaults(answers) : null;
  const stage = stageFor(step);

  function resetBranchAnswers() {
    setWorkType(null);
    setDayShape(null);
    setDayEaters([]);
    setStudentLevel(null);
    setStudentPressures([]);
    setHasFixedCommitments(null);
    setDayFeel(null);
    setHelpWith([]);
    setCarryStyle(null);
  }

  function go(next: Step) {
    setHistory((prev) => [...prev, step]);
    setStep(next);
  }

  function goBack() {
    if (history.length === 0) {
      setStep('role');
      return;
    }
    const prev = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setStep(prev);
  }

  function chooseRole(nextRole: UserRole) {
    if (nextRole !== role) resetBranchAnswers();
    setRole(nextRole);
    setHistory(['role']);
    setStep('fast_track');
  }

  function useDefaults() {
    if (!carryStyle) setCarryStyle('unsure');
    setHistory((prev) => [...prev, step]);
    setStep('hours');
  }

  function startDetailedQuestions() {
    const r = role;
    if (!r) {
      setStep('role');
      return;
    }
    if (r === 'professional') go('professional_work');
    else if (r === 'student') go('student_level');
    else if (r === 'knowledge_worker' || r === 'personal') go('knowledge_day');
    else go('carry');
  }

  function skipToHours() {
    if (!carryStyle) setCarryStyle('unsure');
    setHistory((prev) => [...prev, step]);
    setStep('hours');
  }

  function toggleMulti<T>(list: T[], value: T, max?: number): T[] {
    if (list.includes(value)) return list.filter((x) => x !== value);
    if (max && list.length >= max) return list;
    return [...list, value];
  }

  function ChoiceButton(props: {
    selected: boolean;
    onClick: () => void;
    children: React.ReactNode;
  }) {
    return (
      <button
        type="button"
        className={props.selected ? 'onboard-choice selected' : 'onboard-choice'}
        onClick={props.onClick}
        aria-pressed={props.selected}
      >
        <span className="onboard-choice__label">{props.children}</span>
        <span className="onboard-choice__tick" aria-hidden="true">
          <svg className="motion-tick" viewBox="0 0 20 20">
            <path d="M4.4 10.6l3.8 3.8 7.4-8.2" />
          </svg>
        </span>
      </button>
    );
  }

  const dayNames = [...workDays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((value) => DAY_OPTIONS.find((day) => day.value === value)?.name ?? '')
    .filter(Boolean);
  const scheduleLine = `Hours: ${workStart || '08:00'}–${workEnd || '16:00'} · ${dayNames.length ? dayNames.join(', ') : 'No work days selected'}`;

  return (
    <div className="auth-shell onboard-shell">
      <div className="auth-card onboard-card">
        <div className="onboard-header">
          {step !== 'role' ? (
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

        {step === 'role' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>What best describes your day?</h1>
              <p className="auth-sub">Dokkit shapes your setup from this. You can change it later.</p>
            </div>
            <div className="onboard-choices" role="group" aria-label="Choose your role">
              {ROLE_OPTIONS.map((o) => (
                <ChoiceButton key={o.value} selected={role === o.value} onClick={() => chooseRole(o.value)}>
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'fast_track' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>Start with defaults?</h1>
              <p className="auth-sub">Dokkit sets sensible defaults. Or answer a few questions to tune your day.</p>
            </div>
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              onClick={useDefaults}
            >
              Use defaults
            </button>
            <button
              type="button"
              className="btn btn-ghost onboard-secondary"
              onClick={startDetailedQuestions}
            >
              Answer a few questions
            </button>
          </>
        )}

        {step === 'professional_work' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>What kind of work?</h1>
              <p className="auth-sub">Pick the closest match.</p>
            </div>
            <div className="onboard-choices" role="group" aria-label="Type of work">
              {WORK_TYPE_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={workType === o.value}
                  onClick={() => {
                    setWorkType(o.value);
                    go('professional_day');
                  }}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'professional_day' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>How do your days run?</h1>
            </div>
            <div className="onboard-choices" role="group" aria-label="Day shape">
              {DAY_SHAPE_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={dayShape === o.value}
                  onClick={() => {
                    setDayShape(o.value);
                    go('professional_eaters');
                  }}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'professional_eaters' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>What takes the most time?</h1>
              <p className="auth-sub">Pick up to three.</p>
            </div>
            <div className="onboard-choices" role="group" aria-label="What takes the most time">
              {DAY_EATER_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={dayEaters.includes(o.value)}
                  onClick={() => setDayEaters(toggleMulti(dayEaters, o.value, 3))}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              disabled={dayEaters.length === 0}
              onClick={() => go('carry')}
            >
              Continue
            </button>
            <button type="button" className="btn-text onboard-link" onClick={skipToHours}>
              Skip
            </button>
          </>
        )}

        {step === 'student_level' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>What are you studying?</h1>
            </div>
            <div className="onboard-choices" role="group" aria-label="Study level">
              {STUDENT_LEVEL_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={studentLevel === o.value}
                  onClick={() => {
                    setStudentLevel(o.value);
                    go('student_pressures');
                  }}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'student_pressures' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>What puts pressure on your week?</h1>
              <p className="auth-sub">Pick any that apply.</p>
            </div>
            <div className="onboard-choices" role="group" aria-label="Sources of pressure">
              {STUDENT_PRESSURE_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={studentPressures.includes(o.value)}
                  onClick={() => setStudentPressures(toggleMulti(studentPressures, o.value))}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              disabled={studentPressures.length === 0}
              onClick={() => go('student_fixed')}
            >
              Continue
            </button>
            <button type="button" className="btn-text onboard-link" onClick={skipToHours}>
              Skip
            </button>
          </>
        )}

        {step === 'student_fixed' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>Any fixed commitments?</h1>
              <p className="auth-sub">Lectures, labs, shifts.</p>
            </div>
            <div className="onboard-choices" role="group" aria-label="Fixed commitments">
              {(['yes', 'sometimes', 'rarely'] as const).map((v) => (
                <ChoiceButton
                  key={v}
                  selected={hasFixedCommitments === v}
                  onClick={() => {
                    setHasFixedCommitments(v);
                    go('carry');
                  }}
                >
                  {v === 'yes' ? 'Yes' : v === 'sometimes' ? 'Sometimes' : 'Rarely or no'}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'knowledge_day' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>How do your days feel?</h1>
            </div>
            <div className="onboard-choices" role="group" aria-label="How your days feel">
              {DAY_FEEL_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={dayFeel === o.value}
                  onClick={() => {
                    setDayFeel(o.value);
                    go('knowledge_help');
                  }}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'knowledge_help' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>What should Dokkit help with most?</h1>
              <p className="auth-sub">Pick any that apply.</p>
            </div>
            <div className="onboard-choices" role="group" aria-label="What Dokkit should help with">
              {HELP_WITH_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={helpWith.includes(o.value)}
                  onClick={() => setHelpWith(toggleMulti(helpWith, o.value))}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              disabled={helpWith.length === 0}
              onClick={() => go('carry')}
            >
              Continue
            </button>
            <button type="button" className="btn-text onboard-link" onClick={skipToHours}>
              Skip
            </button>
          </>
        )}

        {step === 'carry' && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>When work does not finish, what happens?</h1>
            </div>
            <div className="onboard-choices" role="group" aria-label="What happens to unfinished work">
              {CARRY_OPTIONS.map((o) => (
                <ChoiceButton
                  key={o.value}
                  selected={carryStyle === o.value}
                  onClick={() => {
                    setCarryStyle(o.value);
                    go('hours');
                  }}
                >
                  {o.label}
                </ChoiceButton>
              ))}
            </div>
          </>
        )}

        {step === 'hours' && (
          <form
            className="onboard-hours"
            onSubmit={(event) => {
              event.preventDefault();
              go('summary');
            }}
          >
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>When does your day fit work?</h1>
              <p className="auth-sub">Dokkit uses these hours to plan. They are not a strict schedule.</p>
            </div>

            <div className="onboard-field">
              <span className="onboard-field__label" id="onboard-hours-label">Hours</span>
              <div className="onboard-time-row" role="group" aria-labelledby="onboard-hours-label">
                <label className="onboard-time">
                  <span>Start</span>
                  <input
                    type="time"
                    value={workStart}
                    onChange={(e) => setWorkStart(e.target.value)}
                    aria-label="Day starts"
                    required
                  />
                </label>
                <span className="onboard-time-sep" aria-hidden="true">to</span>
                <label className="onboard-time">
                  <span>End</span>
                  <input
                    type="time"
                    value={workEnd}
                    onChange={(e) => setWorkEnd(e.target.value)}
                    aria-label="Day ends"
                    required
                  />
                </label>
              </div>
            </div>

            <div className="onboard-field">
              <span className="onboard-field__label">Days</span>
              <div className="onboard-days" role="group" aria-label="Work days">
                {DAY_OPTIONS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    className={workDays.includes(d.value) ? 'day-toggle-btn active' : 'day-toggle-btn'}
                    onClick={() => onToggleWorkDay(d.value)}
                    aria-label={d.name}
                    aria-pressed={workDays.includes(d.value)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="onboard-field">
              <span className="onboard-field__label">
                Base locations <span className="onboard-optional">optional</span>
              </span>
              <label className="onboard-place">
                <span>Home</span>
                <LocationAutocomplete
                  value={homeLocation}
                  placeholder="Home address"
                  onChange={setHomeLocation}
                  onPlaceSelected={onHomeSelected}
                  aria-label="Home address"
                />
              </label>
              <label className="onboard-place">
                <span>Work or base</span>
                <LocationAutocomplete
                  value={workLocation}
                  placeholder="Work address"
                  onChange={setWorkLocation}
                  onPlaceSelected={onWorkSelected}
                  aria-label="Work or base address"
                />
              </label>
            </div>

            <button type="submit" className="btn btn-steel onboard-primary">
              Continue
            </button>
          </form>
        )}

        {step === 'summary' && answers && defaults && (
          <>
            <div className="onboard-intro">
              <h1 className="auth-title" ref={titleRef} tabIndex={-1}>{getOnboardingHeadline(answers)}</h1>
              <p className="auth-sub">Starting settings only. Change anything in Preferences.</p>
            </div>
            <ul className="onboard-summary">
              {[
                ...describeOnboardingAnswers(answers).slice(0, 2),
                ...defaults.summaryLines,
                scheduleLine,
              ].map((line) => (
                <li className="onboard-summary-item" key={line}>
                  <span className="onboard-summary-mark" aria-hidden="true" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            {onboardError ? (
              <p className="auth-error" role="alert">{onboardError}</p>
            ) : null}
            <button
              type="button"
              className="btn btn-steel onboard-primary"
              onClick={() => onComplete(answers)}
              disabled={onboardSaving}
            >
              {onboardSaving ? 'Saving…' : 'Go to Today'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
