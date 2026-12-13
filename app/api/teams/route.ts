import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { createTeam, listActiveTeams } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';

export const runtime = 'nodejs';

/**
 * A database error carries `code`, `details` and `hint` beside its message.
 * They are saved with the log so the admin Errors page shows the real cause.
 */
function createFailureContext(error: unknown, name: unknown) {
  const row = error as
    | { code?: unknown; details?: unknown; hint?: unknown }
    | null;
  return {
    name: typeof name === 'string' ? name.slice(0, 100) : null,
    code: typeof row?.code === 'string' ? row.code : null,
    details: typeof row?.details === 'string' ? row.details : null,
    hint: typeof row?.hint === 'string' ? row.hint : null,
  };
}

/** Teams the caller owns or actively belongs to, for the Account list. */
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const teams = await listActiveTeams(
      createSupabaseTeamStore(),
      auth.userId
    );
    return NextResponse.json(
      { teams },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[api/teams] list failed', error);
    return NextResponse.json(
      { error: 'Could not load teams.' },
      { status: 500 }
    );
  }
}

/** Create the caller's team. The caller is the only owner. */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(`user:${auth.userId}:teams-create`);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many team requests. Try again in a minute.' },
      { status: 429 }
    );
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
    await logError(
      'server',
      'teams:create',
      error,
      createFailureContext(error, body?.name),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not create the team.' },
      { status: 500 }
    );
  }
}
