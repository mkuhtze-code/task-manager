import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { isTeamId, isUserId } from '@/lib/teams/validation';
import {
  acceptTaskOffer,
  cancelTaskOffer,
  declineTaskOffer,
} from '@/lib/teams/taskOffers';
import { createSupabaseTaskOfferStore } from '@/lib/teams/taskOfferStore';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string; offerId: string }> };

/**
 * Answer one offer. The target sends `{ "action": "accept" }` or
 * `{ "action": "decline" }`. Accept adds the task to the caller's own list.
 */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const rate = await checkRateLimit(`user:${auth.userId}:team-offer-answer`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  if (!isTeamId(params.teamId) || !isUserId(params.offerId)) {
    return NextResponse.json({ error: 'A valid offer id is required.' }, { status: 400 });
  }

  let body: { action?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (body?.action !== 'accept' && body?.action !== 'decline') {
    return NextResponse.json(
      { error: 'The action must be accept or decline.' },
      { status: 400 }
    );
  }

  const store = createSupabaseTaskOfferStore();
  try {
    if (body.action === 'accept') {
      const result = await acceptTaskOffer(store, {
        userId: auth.userId,
        teamId: params.teamId,
        offerId: params.offerId,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json(result.value, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const result = await declineTaskOffer(store, {
      userId: auth.userId,
      teamId: params.teamId,
      offerId: params.offerId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ offer: result.value }, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    await logError(
      'server',
      'teams:offer-answer',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        offerId: params.offerId,
        action: body.action,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not answer this offer.' },
      { status: 500 }
    );
  }
}

/** The sender or a manager withdraws an open offer. */
export async function DELETE(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const rate = await checkRateLimit(`user:${auth.userId}:team-offer-cancel`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  if (!isTeamId(params.teamId) || !isUserId(params.offerId)) {
    return NextResponse.json({ error: 'A valid offer id is required.' }, { status: 400 });
  }

  try {
    const result = await cancelTaskOffer(createSupabaseTaskOfferStore(), {
      actorId: auth.userId,
      teamId: params.teamId,
      offerId: params.offerId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ offer: result.value }, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    await logError(
      'server',
      'teams:offer-cancel',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        offerId: params.offerId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not cancel this offer.' },
      { status: 500 }
    );
  }
}
