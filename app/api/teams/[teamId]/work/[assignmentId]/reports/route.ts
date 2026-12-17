import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { isTeamId } from '@/lib/teams/validation';
import {
  listWorkReports,
  reportWork,
} from '@/lib/teams/workReports';
import { createSupabaseWorkReportStore } from '@/lib/teams/workReportStore';
import { teamFailureContext } from '@/lib/teams/failureContext';

export const runtime = 'nodejs';

type Params = { params: Promise<{ teamId: string; assignmentId: string }> };

/** Reports for one assignment, scoped to the caller's role in the team. */
export async function GET(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isTeamId(params.teamId) || !isTeamId(params.assignmentId)) {
    return NextResponse.json({ error: 'A valid assignment id is required.' }, { status: 400 });
  }

  try {
    const result = await listWorkReports(createSupabaseWorkReportStore(), {
      userId: auth.userId,
      teamId: params.teamId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      {
        reports: result.value.reports.filter(
          (report) => report.assignmentId === params.assignmentId
        ),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    await logError(
      'server',
      'teams:work-reports-list',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        assignmentId: params.assignmentId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not load the work reports.' },
      { status: 500 }
    );
  }
}

/** The person doing the work reports back with a status, note and photo. */
export async function POST(request: NextRequest, context: Params) {
  const params = await context.params;
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(
    `user:${auth.userId}:team-work-report`,
    'strict'
  );
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many reports. Try again in a minute.' },
      { status: 429 }
    );
  }

  if (!isTeamId(params.teamId) || !isTeamId(params.assignmentId)) {
    return NextResponse.json({ error: 'A valid assignment id is required.' }, { status: 400 });
  }

  let body:
    | {
        status?: unknown;
        note?: unknown;
        photoPath?: unknown;
      }
    | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  try {
    const result = await reportWork(createSupabaseWorkReportStore(), {
      userId: auth.userId,
      teamId: params.teamId,
      assignmentId: params.assignmentId,
      status: body?.status,
      note: body?.note,
      photoPath: body?.photoPath,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ report: result.value }, { status: 201 });
  } catch (error) {
    await logError(
      'server',
      'teams:work-report',
      error,
      teamFailureContext(error, {
        teamId: params.teamId,
        assignmentId: params.assignmentId,
      }),
      auth.userId
    );
    return NextResponse.json(
      { error: 'Could not send the report.' },
      { status: 500 }
    );
  }
}
