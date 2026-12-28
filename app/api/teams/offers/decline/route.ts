import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { isUserId } from '@/lib/teams/validation';
import { declinePushedTask } from '@/lib/teams/taskOffers';
import { createSupabaseTaskOfferStore } from '@/lib/teams/taskOfferStore';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

/**
 * The receiver declines a pushed task from Today. This moves the shared offer
 * from pending to declined and returns a moved original task to its sender.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rate = await checkRateLimit(`user:${auth.userId}:team-offer-decline`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  let body: { taskId?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (typeof body?.taskId !== 'string' || !isUserId(body.taskId)) {
    return NextResponse.json({ error: 'A valid task id is required.' }, { status: 400 });
  }

  try {
    const result = await declinePushedTask(createSupabaseTaskOfferStore(), {
      userId: auth.userId,
      taskId: body.taskId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.value, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    await logError(
      'server',
      'teams:offer-decline',
      error,
      teamFailureContext(error, { taskId: body.taskId }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not decline this task.' },
      { status: 500 }
    );
  }
}
