/**
 * Reliable onboarding completion for a phone on a weak connection.
 *
 * The completion payload is saved locally before the network call. A dropped
 * connection keeps the local copy and lets the person into Today; the payload
 * is retried on the next load and when the browser comes back online. The
 * server route is idempotent, so a retry after a lost response is safe.
 */

import type { OnboardingAnswers } from '@/lib/onboardingTypes';
import type { UserProfile } from '@/lib/userProfile';
import { settingsPatchFromProfile } from '@/lib/userProfile';
import { dayShapeColumn } from '@/lib/onboardingAnswers';

export type OnboardingCompletionSnapshot = {
  work_start: string;
  work_end: string;
  work_days: number[];
  home_location_text: string | null;
  home_lat: number | null;
  home_lng: number | null;
  work_location_text: string | null;
  work_lat: number | null;
  work_lng: number | null;
};

export type OnboardingCompletionPayload = OnboardingCompletionSnapshot & {
  onboarding_answers: OnboardingAnswers;
  role: OnboardingAnswers['role'];
  work_type: string | null;
  carry_style: OnboardingAnswers['carryStyle'];
  day_shape: string | null;
  soft_cost_scale: number;
  same_day_protection: string;
  jobs_emphasis: string;
  travel_emphasis: boolean;
  meetings_emphasis: boolean;
  sort_mode: string;
};

export function buildOnboardingCompletionPayload(
  answers: OnboardingAnswers,
  profile: UserProfile,
  snapshot: OnboardingCompletionSnapshot
): OnboardingCompletionPayload {
  return {
    ...snapshot,
    onboarding_answers: answers,
    role: answers.role,
    work_type: answers.workType ?? null,
    carry_style: answers.carryStyle,
    day_shape: dayShapeColumn(answers),
    ...settingsPatchFromProfile(profile),
  } as OnboardingCompletionPayload;
}

export const PENDING_ONBOARDING_PREFIX = 'dokkit-onboarding-pending:';
export const FIRST_RUN_PREFIX = 'dokkit-first-run:';

export function pendingOnboardingKey(userId: string): string {
  return `${PENDING_ONBOARDING_PREFIX}${userId}`;
}

export function firstRunKey(userId: string): string {
  return `${FIRST_RUN_PREFIX}${userId}`;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function savePendingOnboarding(
  userId: string,
  payload: OnboardingCompletionPayload,
  storage: Storage | null = defaultStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(pendingOnboardingKey(userId), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function readPendingOnboarding(
  userId: string,
  storage: Storage | null = defaultStorage()
): OnboardingCompletionPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(pendingOnboardingKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const answers = (parsed as { onboarding_answers?: OnboardingAnswers }).onboarding_answers;
    if (!answers || typeof answers.role !== 'string') return null;
    return parsed as OnboardingCompletionPayload;
  } catch {
    return null;
  }
}

export function clearPendingOnboarding(
  userId: string,
  storage: Storage | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(pendingOnboardingKey(userId));
  } catch {
    /* storage unavailable */
  }
}

export function markFirstRun(userId: string, storage: Storage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(firstRunKey(userId), '1');
  } catch {
    /* storage unavailable */
  }
}

export function hasPendingFirstRun(
  userId: string,
  storage: Storage | null = defaultStorage()
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(firstRunKey(userId)) === '1';
  } catch {
    return false;
  }
}

export function clearFirstRun(userId: string, storage: Storage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(firstRunKey(userId));
  } catch {
    /* storage unavailable */
  }
}

export type OnboardingPostResult =
  | { status: 'synced' }
  | { status: 'pending'; message: string }
  | { status: 'rejected'; message: string };

type FetchLike = typeof fetch;

export async function postOnboardingCompletion(options: {
  token: string;
  payload: OnboardingCompletionPayload;
  endpoint?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}): Promise<OnboardingPostResult> {
  const {
    token,
    payload,
    // Must match basePath in next.config.mjs (see lib/authedFetch.ts).
    endpoint = '/app/api/account/complete-onboarding',
    fetchImpl = fetch,
    timeoutMs = 12_000,
  } = options;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller && timeoutMs > 0
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller?.signal,
    });
    const json = await res.json().catch(() => ({} as Record<string, unknown>));
    if (res.ok) return { status: 'synced' };
    if (res.status >= 500 || res.status === 408 || res.status === 429) {
      return {
        status: 'pending',
        message: 'Saved on this phone. Setup will finish syncing when you are back online.',
      };
    }
    return {
      status: 'rejected',
      message:
        typeof (json as { error?: unknown }).error === 'string'
          ? (json as { error: string }).error
          : 'Could not save your setup. Please try again.',
    };
  } catch {
    return {
      status: 'pending',
      message: 'Saved on this phone. Setup will finish syncing when you are back online.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function flushPendingOnboarding(options: {
  userId: string;
  token: string;
  endpoint?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  storage?: Storage | null;
}): Promise<OnboardingPostResult | { status: 'none' }> {
  const { userId, token, storage = defaultStorage() } = options;
  const payload = readPendingOnboarding(userId, storage);
  if (!payload) return { status: 'none' };
  const result = await postOnboardingCompletion({
    token,
    payload,
    endpoint: options.endpoint,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });
  if (result.status === 'synced') clearPendingOnboarding(userId, storage);
  return result;
}
