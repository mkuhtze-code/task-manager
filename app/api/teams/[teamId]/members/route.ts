import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { inviteTeamMember } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';

export const runtime = 'nodejs';

type Params = { params: { teamId: string } };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Invite one person to a team. The service checks that the caller is the owner
 * or an admin, that the owner's plan allows a seat, and that the team has a
 * free seat. An invite is not a seat until the person joins.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!UUID.test(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }

  let body: { email?: unknown; role?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  try {
    const result = await inviteTeamMember(createSupabaseTeamStore(), {
      userId: auth.userId,
      teamId: params.teamId,
      email: body?.email,
      role: body?.role,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      {
        member: {
          userId: result.value.user_id,
          role: result.value.role,
          status: result.value.status,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[api/teams/members] invite failed', error);
    return NextResponse.json(
      { error: 'Could not invite this person.' },
      { status: 500 }
    );
  }
}
