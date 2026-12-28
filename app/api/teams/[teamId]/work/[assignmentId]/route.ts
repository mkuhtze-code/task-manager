import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { isTeamId } from '@/lib/teams/validation';
import { cancelWorkAssignment } from '@/lib/teams/workAssignments';
import { createSupabaseWorkStore } from '@/lib/teams/workStore';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string; assignmentId: string }> };

/** The sender or a manager withdraws an open assignment. */
export async function DELETE(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const rate = await checkRateLimit(`user:${auth.userId}:team-work-cancel`);
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  if (!isTeamId(params.teamId) || !isTeamId(params.assignmentId)) {
    return NextResponse.json(
      { error: 'A valid assignment id is required.' },
      { status: 400 }
    );
  }

  try {
    const result = await cancelWorkAssignment(createSupabaseWorkStore(), {
      actorId: auth.userId,
      teamId: params.teamId,
      assignmentId: params.assignmentId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ assignment: result.value }, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    await logError(
      'server',
      'teams:work-cancel',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        assignmentId: params.assignmentId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not cancel this work.' },
      { status: 500 }
    );
  }
}
