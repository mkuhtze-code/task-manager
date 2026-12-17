import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { getTeamDetail } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { isTeamId } from '@/lib/teams/validation';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string }> };

/** One team the caller owns or actively belongs to, with member identities. */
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
    const team = await getTeamDetail(
      createSupabaseTeamStore(),
      auth.userId,
      params.teamId
    );
    if (!team) {
      return NextResponse.json({ error: 'Team not found.' }, { status: 404 });
    }
    return NextResponse.json(
      { team },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[api/teams/detail] read failed', error);
    return NextResponse.json(
      { error: 'Could not load this team.' },
      { status: 500 }
    );
  }
}
