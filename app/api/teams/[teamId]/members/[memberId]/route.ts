import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { changeTeamMemberRole, removeTeamMember } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { teamFailureContext } from '@/lib/teams/failureContext';
import { isTeamId, isUserId } from '@/lib/teams/validation';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string; memberId: string }> };

function badIds(params: Awaited<Params['params']>): NextResponse | null {
  if (!isTeamId(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }
  if (!isUserId(params.memberId)) {
    return NextResponse.json({ error: 'A valid member id is required.' }, { status: 400 });
  }
  return null;
}

/** Change one member between admin and member. */
export async function PATCH(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const rate = await checkRateLimit(`user:${auth.userId}:team-role`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  const invalid = badIds(params);
  if (invalid) return invalid;

  let body: { role?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  try {
    const result = await changeTeamMemberRole(createSupabaseTeamStore(), {
      actorId: auth.userId,
      teamId: params.teamId,
      memberId: params.memberId,
      role: body?.role,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      { team: result.value },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    await logError(
      'server',
      'teams:member-role',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        memberId: params.memberId,
        role: body?.role,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not change this role.' },
      { status: 500 }
    );
  }
}

/** Remove one member from the team. The row is kept as removed. */
export async function DELETE(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const rate = await checkRateLimit(`user:${auth.userId}:team-remove`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  const invalid = badIds(params);
  if (invalid) return invalid;

  try {
    const result = await removeTeamMember(createSupabaseTeamStore(), {
      actorId: auth.userId,
      teamId: params.teamId,
      memberId: params.memberId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      { team: result.value },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    await logError(
      'server',
      'teams:member-remove',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        memberId: params.memberId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not remove this member.' },
      { status: 500 }
    );
  }
}
