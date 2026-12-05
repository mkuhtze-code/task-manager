export type WorkLocationChoice = 'home' | 'office' | 'flexible';
export type WorkLocationPreferences = Record<string, WorkLocationChoice>;
export type DailyWorkLocationOverrides = Record<string, WorkLocationChoice>;

const choices = new Set<WorkLocationChoice>(['home', 'office', 'flexible']);

export function normalizeWorkLocationChoice(value: unknown): WorkLocationChoice {
  return typeof value === 'string' && choices.has(value as WorkLocationChoice)
    ? value as WorkLocationChoice : 'flexible';
}

export function resolveWorkLocationForDate(input: {
  date: string;
  weekdayPreferences?: unknown;
  dailyOverrides?: unknown;
}) {
  const parsed = new Date(input.date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
      !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input.date) {
    throw new Error('A valid YYYY-MM-DD date is required.');
  }
  const weekday = String(parsed.getUTCDay());
  const preferences = input.weekdayPreferences && typeof input.weekdayPreferences === 'object'
    ? input.weekdayPreferences as Record<string, unknown> : {};
  const overrides = input.dailyOverrides && typeof input.dailyOverrides === 'object'
    ? input.dailyOverrides as Record<string, unknown> : {};
  const preference = normalizeWorkLocationChoice(preferences[weekday]);
  const rawOverride = overrides[input.date];
  const override = rawOverride === undefined ? null : normalizeWorkLocationChoice(rawOverride);
  const intended = override ?? preference;
  return {
    date: input.date,
    weekday: parsed.getUTCDay(),
    preference,
    override,
    intended,
    source: override ? 'date_override' as const : 'weekday_preference' as const,
    requiresUserChoice: intended === 'flexible',
    autonomousChoice: null,
  };
}

export function mergeDailyWorkLocationOverride(
  current: unknown,
  date: string,
  choice: WorkLocationChoice | null,
  today: string,
): DailyWorkLocationOverrides {
  const existing = current && typeof current === 'object' && !Array.isArray(current)
    ? current as Record<string, unknown> : {};
  const merged: DailyWorkLocationOverrides = {};
  for (const [key, value] of Object.entries(existing)) {
    // Retain future plans and recent history; discard only stale overrides.
    if (key >= today && /^\d{4}-\d{2}-\d{2}$/.test(key) && choices.has(value as WorkLocationChoice)) {
      merged[key] = value as WorkLocationChoice;
    }
  }
  if (choice === null) delete merged[date];
  else merged[date] = choice;
  return merged;
}
