import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { maskEmail } from '@/lib/admin/privacy';
import { inviteTeamMember } from '@/lib/teams/service';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { isTeamId } from '@/lib/teams/validation';
import { sendTeamInviteEmail } from '@/lib/teams/inviteEmail';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string }> };

/** Invites are the most abusable team action: they send mail from our domain. */
const MAX_INVITES_PER_TEAM_PER_HOUR = 20;
const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Count this team's invite actions from the last hour. Every invite writes one
 * `member_invited` activity row, so a cancel-and-re-invite counts again; a
 * count of pending rows would miss it because the row is reused. A failed read
 * logs and lets the invite through: the per-user limiter still protects the
 * endpoint, and an outage must not stop a manager from inviting a person.
 */
async function invitesThisHour(teamId: string): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from('team_activity')
    .select('id', { count: 'exact', head: true })
    .eq('team_id', teamId)
    .eq('action', 'member_invited')
    .gte('created_at', new Date(Date.now() - ONE_HOUR_MS).toISOString());
  if (error) {
    console.error('[api/teams/members] invite cap read failed', error.message);
    return null;
  }
  return count ?? 0;
}

/**
 * Invite one person to a team. The service checks that the caller is the owner
 * or an admin, that the owner's plan allows a seat, and that the team has a
 * free seat. An invite is not a seat until the person joins.
 */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(
    `user:${auth.userId}:team-invite`,
    'strict'
  );
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many invites. Try again in a minute.' },
      { status: 429 }
    );
  }

  if (!isTeamId(params.teamId)) {
    return NextResponse.json({ error: 'A valid team id is required.' }, { status: 400 });
  }

  let body: { email?: unknown; role?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const recentInvites = await invitesThisHour(params.teamId);
  if (recentInvites != null && recentInvites >= MAX_INVITES_PER_TEAM_PER_HOUR) {
    return NextResponse.json(
      { error: 'This team has reached its invite limit for now.' },
      { status: 429 }
    );
  }

  try {
    const result = await inviteTeamMember(
      createSupabaseTeamStore(),
      {
        userId: auth.userId,
        teamId: params.teamId,
        email: body?.email,
        role: body?.role,
      },
      sendTeamInviteEmail
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    // One generic response for a new invite, an unknown email, an existing
    // invite/member or the owner: callers cannot use this route as an oracle.
    return NextResponse.json(
      { ok: true, message: 'If that address has an account, the invite was created.' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    await logError(
      'server',
      'teams:invite',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        email:
          typeof body?.email === 'string' ? maskEmail(body.email) : null,
        role: body?.role,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not invite this person.' },
      { status: 500 }
    );
  }
}
