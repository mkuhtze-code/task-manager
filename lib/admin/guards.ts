import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/ratelimit';

/** Extra rate limit for destructive admin actions. Uses the strict bucket. */
export async function guardDestructive(
  actorId: string,
  action: string
): Promise<NextResponse | null> {
  const rate = await checkRateLimit(`admin-danger:${action}:${actorId}`, 'strict');
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts for this action. Wait a minute and try again.' },
      { status: 429 }
    );
  }
  return null;
}

/** Reads a JSON body and returns null when it is missing or not an object. */
export async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

export function parsePage(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function cleanText(value: unknown, max = 200): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}
