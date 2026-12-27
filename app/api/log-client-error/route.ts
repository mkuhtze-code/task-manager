import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';

const MAX_BODY_CHARS = 20_000;
const MAX_MESSAGE = 2_000;
const MAX_STACK = 8_000;
const MAX_COMPONENT_STACK = 2_000;
const MAX_URL = 500;

// Deliberately no auth requirement — a crash can happen before a session
// exists (e.g. on the sign-in screen itself). A strict IP limit and hard
// size/length caps keep this from flooding the error_logs table.
export async function POST(req: NextRequest) {
  const { allowed } = await checkRateLimit(`ip:${getClientIp(req)}:client-error`, 'strict');
  if (!allowed) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }

  const raw = await req.text().catch(() => '');
  if (raw.length > MAX_BODY_CHARS) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  let body: Record<string, unknown> = {};
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = {};
  }

  const message =
    typeof body.message === 'string' ? body.message.slice(0, MAX_MESSAGE) : '';
  const stack = typeof body.stack === 'string' ? body.stack.slice(0, MAX_STACK) : '';
  const componentStack =
    typeof body.componentStack === 'string'
      ? body.componentStack.slice(0, MAX_COMPONENT_STACK)
      : undefined;
  const url = typeof body.url === 'string' ? body.url.slice(0, MAX_URL) : '';

  const err = new Error(message || 'Unknown client error');
  if (stack) err.stack = stack;

  await logError('client', url || 'unknown', err, { componentStack });

  return NextResponse.json({ ok: true });
}
