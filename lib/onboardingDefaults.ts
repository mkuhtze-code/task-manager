import type {
  OnboardingAnswers,
  OnboardingDefaults,
  ProfessionalWorkType,
  UserRole,
} from './onboardingTypes';

/**
 * Derive initial product defaults from onboarding answers.
 * These are priors only — observed durations and carry behaviour
 * override them as the user works.
 */
export function getOnboardingDefaults(answers: OnboardingAnswers): OnboardingDefaults {
  const role = answers.role;
  const workType = answers.workType;
  const carry = answers.carryStyle;
  const dayEaters = answers.dayEaters ?? [];
  const dayShape = answers.dayShape;

  // ── Soft cost scale (untimed tasks) ─────────────────────────────
  let softCostScale = 1.0;
  if (role === 'professional' && (workType === 'trades_field' || workType === 'operations')) {
    softCostScale = 1.25;
  } else if (role === 'student') {
    softCostScale = 0.95;
    // Assessment-heavy periods tend to contain larger, less interruptible work.
    if ((answers.studentPressures ?? []).some((p) => ['assignments', 'exams', 'research', 'group_projects'].includes(p))) {
      softCostScale = 1.05;
    }
  } else if (role === 'personal') {
    softCostScale = 0.85;
  }

  // The day-shape answers tune the initial estimate floor. These remain
  // conservative priors and are replaced by observed task durations.
  if (dayShape === 'one_location_interruptions' || answers.dayFeel === 'interrupt_driven') {
    softCostScale = Math.max(softCostScale, 1.1);
  } else if (answers.dayFeel === 'project_based') {
    softCostScale = Math.max(softCostScale, 1.05);
  }
  if (
    answers.helpWith?.includes('work_life_balance') ||
    dayEaters.some((item) => ['admin', 'waiting', 'deep_work_interruptions'].includes(item))
  ) {
    softCostScale = Math.max(softCostScale, 1.05);
  }

  // ── Same-day protection ─────────────────────────────────────────
  let sameDayProtection: OnboardingDefaults['sameDayProtection'] = 'medium';
  if (carry === 'prefer_same_day') sameDayProtection = 'high';
  else if (carry === 'mostly_moves') sameDayProtection = 'low';
  else if (role === 'personal') sameDayProtection = 'low';
  if (
    carry === 'unsure' &&
    (answers.hasFixedCommitments === 'yes' || answers.helpWith?.includes('rolling_over'))
  ) sameDayProtection = 'high';

  // ── Jobs emphasis ───────────────────────────────────────────────
  let jobsEmphasis: OnboardingDefaults['jobsEmphasis'] = 'light';
  if (role === 'professional') {
    if (workType === 'trades_field') jobsEmphasis = 'heavy';
    else if (workType === 'client_services' || workType === 'operations') jobsEmphasis = 'medium';
    else if (workType === 'creative') jobsEmphasis = 'medium';
  } else if (role === 'student' || role === 'personal') {
    jobsEmphasis = 'off';
  } else if (role === 'knowledge_worker') {
    jobsEmphasis = answers.helpWith?.includes('one_calm_place') ? 'off' : 'light';
  }

  // ── Travel & Meetings ───────────────────────────────────────────
  const highTravel =
    dayShape === 'mostly_on_the_move' ||
    dayShape === 'mix_base_and_sites' ||
    dayEaters.includes('travel') ||
    workType === 'trades_field' ||
    workType === 'operations';

  const highMeetings =
    dayEaters.includes('meetings') ||
    workType === 'client_services' ||
    role === 'knowledge_worker';

  // Unexpected work is a strong signal that Jobs should be easier to reach,
  // without forcing a project workflow on users who did not select one.
  if (
    role === 'professional' &&
    dayEaters.includes('unexpected_jobs') &&
    jobsEmphasis === 'light'
  ) jobsEmphasis = 'medium';

  // ── Summary lines for confirmation screen ───────────────────────
  const summaryLines = buildSummaryLines(answers, {
    jobsEmphasis,
    highTravel,
    highMeetings,
    sameDayProtection,
    softCostScale,
  });

  return {
    softCostScale,
    sameDayProtection,
    jobsEmphasis,
    travelEmphasis: highTravel,
    meetingsEmphasis: highMeetings,
    summaryLines,
  };
}

function buildSummaryLines(
  answers: OnboardingAnswers,
  flags: {
    jobsEmphasis: OnboardingDefaults['jobsEmphasis'];
    highTravel: boolean;
    highMeetings: boolean;
    sameDayProtection: OnboardingDefaults['sameDayProtection'];
    softCostScale: number;
  }
): string[] {
  const lines: string[] = [];

  if (flags.jobsEmphasis === 'heavy') {
    lines.push('Jobs are front and centre for site-based work.');
  } else if (flags.jobsEmphasis === 'medium') {
    lines.push('Jobs are easy to reach when work needs its own place.');
  } else if (flags.jobsEmphasis === 'off') {
    lines.push('Starts task-first. Jobs stay out of the way.');
  } else {
    lines.push('Jobs are there when you need them.');
  }

  if (flags.highTravel) {
    lines.push('Places and travel shape the order of your day.');
  }
  if (flags.highMeetings) {
    lines.push('Meetings stand out and count toward your day.');
  }

  if (flags.sameDayProtection === 'high') {
    lines.push('Same-day work is protected first.');
  } else if (flags.sameDayProtection === 'low') {
    lines.push('Unfinished work moves to the next work day easily.');
  } else {
    lines.push('A balance: some work stays, some moves.');
  }

  if (flags.softCostScale > 1) {
    lines.push('Untimed tasks start with a little more time allowed.');
  }

  return lines.slice(0, 4);
}
/** Short label for the confirmation header. */
export function getOnboardingHeadline(answers: OnboardingAnswers): string {
  const map: Record<UserRole, string> = {
    professional: 'Your setup is ready for work',
    student: 'Your setup is ready for study',
    knowledge_worker: 'Your setup is ready',
    personal: 'Your setup is ready',
    other: 'Your setup is ready',
  };
  return map[answers.role] ?? map.other;
}

export function workTypeLabel(t?: ProfessionalWorkType): string {
  switch (t) {
    case 'trades_field': return 'trades / field work';
    case 'client_services': return 'client services';
    case 'creative': return 'creative work';
    case 'operations': return 'operations / logistics';
    default: return 'professional work';
  }
}
