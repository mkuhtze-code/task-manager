/**
 * Onboarding answer validation and shared setup summary.
 *
 * Answers are the source of truth for starting priors. This module keeps the
 * saved shape valid and role-scoped so a stale answer from a previous branch
 * cannot leak into the profile or the planning priors.
 */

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
  Trade,
  UserRole,
} from '@/lib/onboardingTypes';

export const USER_ROLES: UserRole[] = [
  'professional',
  'student',
  'knowledge_worker',
  'personal',
  'other',
];

export const TRADES: Trade[] = [
  'roofing',
  'building',
  'plumbing',
  'electrical',
  'landscaping',
  'painting',
  'other',
];

export const TRADE_LABELS: Record<Trade, string> = {
  roofing: 'Roofing',
  building: 'Building',
  plumbing: 'Plumbing',
  electrical: 'Electrical',
  landscaping: 'Landscaping',
  painting: 'Painting',
  other: 'Other',
};

export const PROFESSIONAL_WORK_TYPES: ProfessionalWorkType[] = [
  'trades_field',
  'client_services',
  'creative',
  'operations',
  'other_professional',
];

export const DAY_SHAPES: DayShape[] = [
  'mostly_on_the_move',
  'mix_base_and_sites',
  'one_location_interruptions',
  'fairly_structured',
  'other',
];

export const DAY_EATERS: DayEater[] = [
  'travel',
  'meetings',
  'unexpected_jobs',
  'admin',
  'waiting',
  'deep_work_interruptions',
  'none',
];

export const STUDENT_LEVELS: StudentLevel[] = [
  'high_school',
  'undergraduate',
  'postgraduate',
  'professional_course',
  'other',
];

export const STUDENT_PRESSURES: StudentPressure[] = [
  'assignments',
  'exams',
  'classes_plus_work',
  'research',
  'group_projects',
  'staying_on_top',
];

export const DAY_FEELS: DayFeel[] = [
  'structured_flexible',
  'interrupt_driven',
  'project_based',
  'mix',
  'other',
];

export const HELP_WITH: HelpWith[] = [
  'mental_load',
  'what_fits_today',
  'rolling_over',
  'work_life_balance',
  'one_calm_place',
];

export const CARRY_STYLES: CarryStyle[] = [
  'mostly_moves',
  'mixed',
  'prefer_same_day',
  'unsure',
];

const FIXED_COMMITMENTS = ['yes', 'sometimes', 'rarely'] as const;

function pickEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

function pickList<T extends string>(value: unknown, allowed: readonly T[], max?: number): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<T>();
  for (const item of value) {
    const valid = pickEnum(item, allowed);
    if (valid) seen.add(valid);
  }
  if (seen.size === 0) return undefined;
  const list = [...seen];
  return max ? list.slice(0, max) : list;
}

/**
 * Keep only valid answers that belong to the selected role path.
 * Returns null when the required role or carry style is missing.
 */
export function sanitizeOnboardingAnswers(input: unknown): OnboardingAnswers | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const role = pickEnum(raw.role, USER_ROLES);
  if (!role) return null;
  const carryStyle = pickEnum(raw.carryStyle, CARRY_STYLES) ?? 'unsure';
  const answers: OnboardingAnswers = { role, carryStyle };

  if (role === 'professional') {
    const workType = pickEnum(raw.workType, PROFESSIONAL_WORK_TYPES);
    const trade = pickEnum(raw.trade, TRADES);
    const dayShape = pickEnum(raw.dayShape, DAY_SHAPES);
    const dayEaters = pickList(raw.dayEaters, DAY_EATERS, 3);
    if (workType) answers.workType = workType;
    if (trade) answers.trade = trade;
    if (dayShape) answers.dayShape = dayShape;
    if (dayEaters) answers.dayEaters = dayEaters;
  } else if (role === 'student') {
    const studentLevel = pickEnum(raw.studentLevel, STUDENT_LEVELS);
    const studentPressures = pickList(raw.studentPressures, STUDENT_PRESSURES);
    const hasFixedCommitments = pickEnum(raw.hasFixedCommitments, FIXED_COMMITMENTS);
    if (studentLevel) answers.studentLevel = studentLevel;
    if (studentPressures) answers.studentPressures = studentPressures;
    if (hasFixedCommitments) answers.hasFixedCommitments = hasFixedCommitments;
  } else if (role === 'knowledge_worker' || role === 'personal') {
    const dayFeel = pickEnum(raw.dayFeel, DAY_FEELS);
    const helpWith = pickList(raw.helpWith, HELP_WITH);
    if (dayFeel) answers.dayFeel = dayFeel;
    if (helpWith) answers.helpWith = helpWith;
  }

  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    answers.notes = raw.notes.trim().slice(0, 500);
  }
  return answers;
}

/** Flattened day_shape column: professional day shape or day feel. */
export function dayShapeColumn(answers: OnboardingAnswers): DayShape | DayFeel | null {
  return answers.dayShape ?? answers.dayFeel ?? null;
}

const ROLE_LABELS: Record<UserRole, string> = {
  professional: 'Professional or field work',
  student: 'Student',
  knowledge_worker: 'Office or remote work',
  personal: 'Personal tasks',
  other: 'Other',
};

const WORK_TYPE_LABELS: Record<ProfessionalWorkType, string> = {
  trades_field: 'Trades or field work',
  client_services: 'Client services or freelance',
  creative: 'Creative work',
  operations: 'Operations or delivery',
  other_professional: 'Other professional work',
};

const CARRY_LABELS: Record<CarryStyle, string> = {
  mostly_moves: 'Unfinished work usually moves to the next day',
  mixed: 'Some work moves, some must finish today',
  prefer_same_day: 'You try hard to finish today',
  unsure: 'Not sure yet',
};

/** Plain-language lines describing what the person chose during setup. */
export function describeOnboardingAnswers(answers: OnboardingAnswers): string[] {
  const lines: string[] = [`Work style: ${ROLE_LABELS[answers.role]}`];
  if (answers.workType) lines.push(`Type of work: ${WORK_TYPE_LABELS[answers.workType]}`);
  if (answers.trade) lines.push(`Trade: ${TRADE_LABELS[answers.trade]}`);
  if (answers.studentLevel) {
    lines.push(
      `Study: ${
        {
          high_school: 'High school',
          undergraduate: 'Undergraduate',
          postgraduate: 'Postgraduate',
          professional_course: 'Professional course',
          other: 'Other',
        }[answers.studentLevel]
      }`
    );
  }
  if (answers.dayShape) {
    lines.push(
      `Day shape: ${
        {
          mostly_on_the_move: 'Mostly on the move',
          mix_base_and_sites: 'Base and sites',
          one_location_interruptions: 'One place, many interruptions',
          fairly_structured: 'Fairly structured, still shifts',
          other: 'Other',
        }[answers.dayShape]
      }`
    );
  }
  if (answers.dayFeel) {
    lines.push(
      `Day feel: ${
        {
          structured_flexible: 'Structured with some flex',
          interrupt_driven: 'Interruptions keep changing it',
          project_based: 'Longer project work',
          mix: 'A mix of fixed and fluid',
          other: 'Other',
        }[answers.dayFeel]
      }`
    );
  }
  lines.push(`When work carries: ${CARRY_LABELS[answers.carryStyle]}`);
  return lines;
}
