import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { listTeamInvites } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';

export const runtime = 'nodejs';

/**
 * Pending invites for the signed-in person. The route reads no user id from the
 * request, so one account cannot list another account's invites.
 */
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const invites = await listTeamInvites(
      createSupabaseTeamStore(),
      auth.userId
    );
    return NextResponse.json(
      { invites },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[api/teams/invites] list failed', error);
    return NextResponse.json(
      { error: 'Could not load team invites.' },
      { status: 500 }
    );
  }
}
