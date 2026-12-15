import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { logError } from '@/lib/logError';
import { buildTeamHome } from '@/lib/teams/dashboard';
import { createSupabaseTeamStore } from '@/lib/teams/store';
import { createSupabaseWorkStore } from '@/lib/teams/workStore';
import { createSupabaseTaskOfferStore } from '@/lib/teams/taskOfferStore';
import { createSupabaseWorkReportStore } from '@/lib/teams/workReportStore';

export const runtime = 'nodejs';

/**
 * The Teams tab data. Owner and admin get the team dashboard; a plain member
 * gets only their own team work, offers and reports.
 */
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const result = await buildTeamHome(
      {
        teamStore: createSupabaseTeamStore(),
        workStore: createSupabaseWorkStore(),
        offerStore: createSupabaseTaskOfferStore(),
        reportStore: createSupabaseWorkReportStore(),
      },
      auth.userId
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.value, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    await logError('server', 'teams:dashboard', error, {}, auth.userId);
    return NextResponse.json(
      { error: 'Could not load the team dashboard.' },
      { status: 500 }
    );
  }
}
