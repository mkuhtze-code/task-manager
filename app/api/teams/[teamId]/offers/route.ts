import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { isTeamId, isUserId } from '@/lib/teams/validation';
import { listTaskOffers, offerTask } from '@/lib/teams/taskOffers';
import { createSupabaseTaskOfferStore } from '@/lib/teams/taskOfferStore';
import { sendTaskOfferEmail } from '@/lib/teams/taskOfferEmail';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string }> };

/** The offers sent to the caller and the offers the caller sent. */
export async function GET(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isTeamId(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }

  try {
    const result = await listTaskOffers(createSupabaseTaskOfferStore(), {
      userId: auth.userId,
      teamId: params.teamId,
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
      'teams:offers-list',
      error,
      teamFailureContext(error, { teamId: params.teamId }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not load task offers.' },
      { status: 500 }
    );
  }
}

/** Offer one task to one teammate. Only the owner or an admin may offer. */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(
    `user:${auth.userId}:team-offer`,
    'strict'
  );
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many task offers. Try again in a minute.' },
      { status: 429 }
    );
  }

  if (!isTeamId(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }

  let body:
    | {
        targetUserId?: unknown;
        taskId?: unknown;
        title?: unknown;
        notes?: unknown;
        suggestedMins?: unknown;
      }
    | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (typeof body?.targetUserId !== 'string' || !isUserId(body.targetUserId)) {
    return NextResponse.json(
      { error: 'Choose a teammate to receive this task.' },
      { status: 400 }
    );
  }

  try {
    const result = await offerTask(
      createSupabaseTaskOfferStore(),
      {
        actorId: auth.userId,
        teamId: params.teamId,
        targetUserId: body.targetUserId,
        taskId: body.taskId,
        title: body.title,
        notes: body.notes,
        suggestedMins: body.suggestedMins,
      },
      sendTaskOfferEmail
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ offer: result.value }, { status: 201 });
  } catch (error) {
    await logError(
      'server',
      'teams:offer',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        targetUserId:
          typeof body?.targetUserId === 'string' ? body.targetUserId : null,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not offer this task.' },
      { status: 500 }
    );
  }
}
