import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { declineTeamInvite } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { isTeamId } from '@/lib/teams/validation';

export const runtime = 'nodejs';

type Params = { params: { teamId: string } };

/**
 * The invited person declines their own invite. The service only touches the
 * caller's row and only while it is still invited. The row becomes removed.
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
    const result = await declineTeamInvite(createSupabaseTeamStore(), {
      userId: auth.userId,
      teamId: params.teamId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      { declined: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[api/teams/members/decline] decline failed', error);
    return NextResponse.json(
      { error: 'Could not decline this invite.' },
      { status: 500 }
    );
  }
}
