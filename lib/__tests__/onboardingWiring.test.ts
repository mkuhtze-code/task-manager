import { describe, expect, it, vi } from 'vitest';
import {
  dayShapeColumn,
  describeOnboardingAnswers,
  sanitizeOnboardingAnswers,
} from '@/lib/onboardingAnswers';
import {
  buildOnboardingCompletionPayload,
  clearPendingOnboarding,
  flushPendingOnboarding,
  postOnboardingCompletion,
  readPendingOnboarding,
  savePendingOnboarding,
  type OnboardingCompletionPayload,
} from '@/lib/onboardingSync';
import { profileFromAnswers, profileFromSettings } from '@/lib/userProfile';
import { buildStarterPackSpec, seedStarterPack } from '@/lib/starterPack';
import { DAY_OPTIONS } from '@/lib/taskTypes';
import type { OnboardingAnswers } from '@/lib/onboardingTypes';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, String(value)),
  };
}

const SIGNAL_SNAPSHOT = {
  work_start: '09:00',
  work_end: '17:00',
  work_days: [1, 2, 3, 4, 5],
  home_location_text: '1 Home Street',
  home_lat: 51.45,
  home_lng: -2.58,
  work_location_text: '2 Base Road',
  work_lat: 51.46,
  work_lng: -2.59,
};

const FIELD_WORK: OnboardingAnswers = {
  role: 'professional',
  workType: 'trades_field',
  dayShape: 'mostly_on_the_move',
  dayEaters: ['travel', 'unexpected_jobs'],
  carryStyle: 'mixed',
};

describe('onboarding answer sanitising', () => {
  it('drops stale answers from a previous role branch', () => {
    const answers = sanitizeOnboardingAnswers({
      role: 'student',
      carryStyle: 'mixed',
      studentLevel: 'undergraduate',
      studentPressures: ['exams'],
      // Left over from choosing professional first.
      workType: 'trades_field',
      dayShape: 'mostly_on_the_move',
      dayEaters: ['travel'],
    });

    expect(answers).toEqual({
      role: 'student',
      studentLevel: 'undergraduate',
      studentPressures: ['exams'],
      carryStyle: 'mixed',
    });
    expect(answers && 'workType' in answers).toBe(false);
  });

  it('caps multi-choice lists and rejects unknown values', () => {
    const answers = sanitizeOnboardingAnswers({
      role: 'professional',
      carryStyle: 'mixed',
      dayEaters: ['travel', 'meetings', 'admin', 'waiting', 'bogus'],
      workType: 'not-a-work-type',
    });

    expect(answers?.dayEaters).toEqual(['travel', 'meetings', 'admin']);
    expect(answers?.workType).toBeUndefined();
  });

  it('returns null without a valid role and defaults carry to unsure', () => {
    expect(sanitizeOnboardingAnswers({ role: 'chef' })).toBeNull();
    expect(sanitizeOnboardingAnswers({ role: 'personal' })?.carryStyle).toBe('unsure');
  });

  it('stores day feel in day_shape for knowledge and personal paths', () => {
    const inference = sanitizeOnboardingAnswers({
      role: 'knowledge_worker',
      dayFeel: 'interrupt_driven',
      helpWith: ['what_fits_today'],
      carryStyle: 'unsure',
    });
    expect(inference && dayShapeColumn(inference)).toBe('interrupt_driven');
    expect(inference && describeOnboardingAnswers(inference)).toContain('Work style: Office or remote work');
    expect(dayShapeColumn(FIELD_WORK)).toBe('mostly_on_the_move');
  });
});

describe('onboarding completion payload', () => {
  it('saves every answer and matches the profile the app applies', () => {
    const profile = profileFromAnswers(FIELD_WORK);
    const payload = buildOnboardingCompletionPayload(FIELD_WORK, profile, SIGNAL_SNAPSHOT);

    expect(payload.onboarding_answers).toEqual(FIELD_WORK);
    expect(payload.role).toBe('professional');
    expect(payload.work_type).toBe('trades_field');
    expect(payload.carry_style).toBe('mixed');
    expect(payload.day_shape).toBe('mostly_on_the_move');
    expect(payload.jobs_emphasis).toBe('heavy');
    expect(payload.travel_emphasis).toBe(true);
    expect(payload.same_day_protection).toBe('medium');
    expect(payload.sort_mode).toBe('geo_aware');
    expect(payload.work_start).toBe('09:00');
    expect(payload.home_lat).toBe(51.45);

    // Reloading from the saved row reproduces the same profile.
    const reloaded = profileFromSettings(payload as unknown as Record<string, unknown>);
    expect(reloaded.jobsEmphasis).toBe(profile.jobsEmphasis);
    expect(reloaded.travelEmphasis).toBe(profile.travelEmphasis);
    expect(reloaded.meetingsEmphasis).toBe(profile.meetingsEmphasis);
    expect(reloaded.softCostScale).toBe(profile.softCostScale);
    expect(reloaded.anchorSameDayRate).toBe(profile.anchorSameDayRate);
    expect(reloaded.suggestedSortMode).toBe('geo_aware');
  });

  it('keeps every day label accessible and unique', () => {
    expect(DAY_OPTIONS).toHaveLength(7);
    expect(new Set(DAY_OPTIONS.map((day) => day.name)).size).toBe(7);
    expect(DAY_OPTIONS.find((day) => day.value === 1)?.name).toBe('Monday');
  });
});

describe('onboarding sync on a dropped connection', () => {
  const profile = profileFromAnswers(FIELD_WORK);
  const payload: OnboardingCompletionPayload = buildOnboardingCompletionPayload(
    FIELD_WORK,
    profile,
    SIGNAL_SNAPSHOT
  );

  it('keeps the payload locally and queues a retry on a network failure', async () => {
    const storage = memoryStorage();
    savePendingOnboarding('user-1', payload, storage);
    expect(readPendingOnboarding('user-1', storage)).toEqual(payload);

    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    const result = await postOnboardingCompletion({ token: 't', payload, fetchImpl });
    expect(result.status).toBe('pending');
    expect(fetchImpl).toHaveBeenCalledWith(
      '/app/api/account/complete-onboarding',
      expect.objectContaining({ method: 'POST' })
    );
    // Still saved for the next load.
    expect(readPendingOnboarding('user-1', storage)).toEqual(payload);
  });

  it('treats a server 5xx as retryable and a 4xx as rejected', async () => {
    const serverError = vi.fn(async () =>
      new Response(JSON.stringify({ error: 'try later' }), { status: 500 })
    ) as unknown as typeof fetch;
    expect((await postOnboardingCompletion({ token: 't', payload, fetchImpl: serverError })).status).toBe('pending');

    const authError = vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Invalid or expired session' }), { status: 401 })
    ) as unknown as typeof fetch;
    const rejected = await postOnboardingCompletion({ token: 't', payload, fetchImpl: authError });
    expect(rejected).toEqual({ status: 'rejected', message: 'Invalid or expired session' });
  });

  it('flushes the pending payload once and clears it after success', async () => {
    const storage = memoryStorage();
    savePendingOnboarding('user-1', payload, storage);
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch;

    const result = await flushPendingOnboarding({ userId: 'user-1', token: 't', fetchImpl, storage });
    expect(result.status).toBe('synced');
    expect(readPendingOnboarding('user-1', storage)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // Nothing left: no extra request.
    const again = await flushPendingOnboarding({ userId: 'user-1', token: 't', fetchImpl, storage });
    expect(again.status).toBe('none');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    savePendingOnboarding('user-1', payload, storage);
    clearPendingOnboarding('user-1', storage);
    expect(readPendingOnboarding('user-1', storage)).toBeNull();
  });
});

describe('starter pack wiring', () => {
  it('matches student examples to the pressure they picked', () => {
    const exams: OnboardingAnswers = {
      role: 'student',
      studentLevel: 'undergraduate',
      studentPressures: ['exams'],
      carryStyle: 'unsure',
    };
    const spec = buildStarterPackSpec(exams, profileFromAnswers(exams));
    expect(spec.tasks.map((task) => task.text)).toContain('Make an exam revision plan');
    expect(spec.welcomeLine).toMatch(/Remove them anytime/);
  });

  it('uses day eaters and help choices for knowledge work examples', () => {
    const knowledge: OnboardingAnswers = {
      role: 'knowledge_worker',
      dayFeel: 'interrupt_driven',
      helpWith: ['what_fits_today'],
      carryStyle: 'mixed',
    };
    const spec = buildStarterPackSpec(knowledge, profileFromAnswers(knowledge));
    expect(spec.tasks[0].text).toBe('Block a focus slot between meetings');
    expect(spec.tasks[1].text).toBe('List what fits today');
  });

  it('does not add examples when the user already has tasks', async () => {
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({ data: [{ id: 'existing' }] }),
        }),
      }),
    }));
    const inserted = vi.fn();
    const supabase = {
      from: (table: string) => {
        if (table === 'tasks') {
          return {
            select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'existing' }] }) }) }),
            insert: inserted,
          };
        }
        return from();
      },
    };
    const seeded = await seedStarterPack(supabase, 'user-1', FIELD_WORK, profileFromAnswers(FIELD_WORK));
    expect(seeded).toEqual({ taskCount: 0, jobId: null });
    expect(inserted).not.toHaveBeenCalled();
  });
});
