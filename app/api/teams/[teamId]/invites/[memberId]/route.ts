import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { cancelTeamInvite, resendTeamInvite } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { teamFailureContext } from '@/lib/teams/failureContext';
import { isTeamId, isUserId } from '@/lib/teams/validation';
import { sendTeamInviteEmail } from '@/lib/teams/inviteEmail';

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

/** Send the invite email again. The row stays invited if the send fails. */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  // A resend sends mail from our domain, so it uses the strict allowance.
  const { allowed } = await checkRateLimit(
    `user:${auth.userId}:team-invite-resend`,
    'strict'
  );
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many invite resends. Try again in a minute.' },
      { status: 429 }
    );
  }

  const invalid = badIds(params);
  if (invalid) return invalid;

  try {
    const result = await resendTeamInvite(
      createSupabaseTeamStore(),
      {
        actorId: auth.userId,
        teamId: params.teamId,
        memberId: params.memberId,
      },
      sendTeamInviteEmail
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      { emailSent: result.value.emailSent },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    await logError(
      'server',
      'teams:invite-resend',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        memberId: params.memberId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not resend this invite.' },
      { status: 500 }
    );
  }
}

/** Cancel one pending invite and return the remaining invites. */
export async function DELETE(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const rate = await checkRateLimit(`user:${auth.userId}:team-invite-cancel`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  const invalid = badIds(params);
  if (invalid) return invalid;

  try {
    const result = await cancelTeamInvite(createSupabaseTeamStore(), {
      actorId: auth.userId,
      teamId: params.teamId,
      memberId: params.memberId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      { invites: result.value },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    await logError(
      'server',
      'teams:invite-cancel',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        memberId: params.memberId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not cancel this invite.' },
      { status: 500 }
    );
  }
}
