import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { acceptTeamInvite } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { teamFailureContext } from '@/lib/teams/failureContext';
import { isTeamId } from '@/lib/teams/validation';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string }> };

/**
 * The invited person accepts their own invite. The service checks the owner's
 * plan and the active seat count again, then sets the row to active. It never
 * reads a user id from the body.
 */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(`user:${auth.userId}:team-invite-accept`);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many invite requests. Try again in a minute.' },
      { status: 429 }
    );
  }

  if (!isTeamId(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }

  try {
    const result = await acceptTeamInvite(createSupabaseTeamStore(), {
      userId: auth.userId,
      teamId: params.teamId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ team: result.value }, { status: 200 });
  } catch (error) {
    await logError(
      'server',
      'teams:invite-accept',
      error,
      teamFailureContext(error, { teamId: params.teamId }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not accept this invite.' },
      { status: 500 }
    );
  }
}
