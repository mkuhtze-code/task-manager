import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { createTeam } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';

export const runtime = 'nodejs';

/** Create the caller's team. The caller is the only owner. */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: { name?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  try {
    const result = await createTeam(createSupabaseTeamStore(), {
      userId: auth.userId,
      name: body?.name,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ team: result.value }, { status: 201 });
  } catch (error) {
    console.error('[api/teams] create failed', error);
    return NextResponse.json(
      { error: 'Could not create the team.' },
      { status: 500 }
    );
  }
}
