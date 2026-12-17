import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { isTeamId, isUserId } from '@/lib/teams/validation';
import {
  assignJob,
  assignMeeting,
  listTeamWork,
} from '@/lib/teams/workAssignments';
import { createSupabaseWorkStore } from '@/lib/teams/workStore';
import { sendWorkAssignedEmail } from '@/lib/teams/workEmail';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string }> };

/** Work given to the caller, work the caller gave, and what they can give. */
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
    const result = await listTeamWork(createSupabaseWorkStore(), {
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
      'teams:work-list',
      error,
      teamFailureContext(error, { teamId: params.teamId }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not load the team work.' },
      { status: 500 }
    );
  }
}

/** Give one job or meeting to one teammate. Only the owner or an admin may. */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(
    `user:${auth.userId}:team-work`,
    'strict'
  );
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many assignments. Try again in a minute.' },
      { status: 429 }
    );
  }

  if (!isTeamId(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }

  let body:
    | {
        kind?: unknown;
        targetUserId?: unknown;
        itemId?: unknown;
      }
    | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (typeof body?.targetUserId !== 'string' || !isUserId(body.targetUserId)) {
    return NextResponse.json(
      { error: 'Choose a teammate to receive this work.' },
      { status: 400 }
    );
  }
  if (body.kind !== 'job' && body.kind !== 'meeting') {
    return NextResponse.json(
      { error: 'The kind must be job or meeting.' },
      { status: 400 }
    );
  }

  const store = createSupabaseWorkStore();
  const input = {
    actorId: auth.userId,
    teamId: params.teamId,
    targetUserId: body.targetUserId,
    itemId: body.itemId,
  };

  try {
    const result =
      body.kind === 'job'
        ? await assignJob(store, input, sendWorkAssignedEmail)
        : await assignMeeting(store, input, sendWorkAssignedEmail);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ assignment: result.value }, { status: 201 });
  } catch (error) {
    await logError(
      'server',
      'teams:work-assign',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        kind: body.kind,
        targetUserId:
          typeof body?.targetUserId === 'string' ? body.targetUserId : null,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not give this work.' },
      { status: 500 }
    );
  }
}
