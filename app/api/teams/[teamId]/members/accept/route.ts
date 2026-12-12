import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { acceptTeamInvite } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { isTeamId } from '@/lib/teams/validation';

export const runtime = 'nodejs';

type Params = { params: { teamId: string } };

/**
 * The invited person accepts their own invite. The service checks the owner's
 * plan and the active seat count again, then sets the row to active. It never
 * reads a user id from the body.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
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
    console.error('[api/teams/members/accept] accept failed', error);
    return NextResponse.json(
      { error: 'Could not accept this invite.' },
      { status: 500 }
    );
  }
}
