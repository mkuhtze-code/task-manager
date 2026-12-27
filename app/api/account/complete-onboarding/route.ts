import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { hasOAuthClientIdClaim } from '@/lib/oauthAccessToken';
import { dayShapeColumn, sanitizeOnboardingAnswers } from '@/lib/onboardingAnswers';
import { profileFromAnswers, settingsPatchFromProfile, type UserProfile } from '@/lib/userProfile';
import { seedStarterPack } from '@/lib/starterPack';

/**
 * Persist onboarding with service role.
 * Strategy: ensure row → persist profile and derived defaults → mark onboarded → verify.
 * A profile write failure must leave onboarding incomplete so the user can retry.
 *
 * Idempotent: a phone retry after a dropped response writes the same profile,
 * marks onboarded again and never duplicates the starter pack.
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const token = authHeader?.replace(/^Bearer\s+/i, '');
  if (!token) {
    return NextResponse.json({ error: 'Missing authorization token' }, { status: 401 });
  }
  if (hasOAuthClientIdClaim(token)) {
    return NextResponse.json({ error: 'OAuth client tokens are only accepted by the Dokkit MCP endpoint.' }, { status: 403 });
  }

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !authData.user) {
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 401 });
  }

  const userId = authData.user.id;

  const { data: account, error: accountError } = await supabaseAdmin
    .from('account_status')
    .select('status')
    .eq('user_id', userId)
    .maybeSingle();
  if (accountError) {
    return NextResponse.json({ error: 'Could not verify account access' }, { status: 503 });
  }
  if (!account || account.status !== 'active') {
    return NextResponse.json({ error: 'This account is no longer active' }, { status: 403 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  // 1) Ensure a settings row exists (initialize may have been skipped).
  const { error: ensureError } = await supabaseAdmin
    .from('user_settings')
    .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (ensureError) {
    console.error('[complete-onboarding] ensure row', ensureError);
    return NextResponse.json(
      { error: `Could not create user_settings: ${ensureError.message}` },
      { status: 500 }
    );
  }

  // 2) Persist profile, hours and derived priors before setting onboarded.
  const profilePatch: Record<string, unknown> = {};
  const copy = (key: string) => {
    if (body[key] !== undefined) profilePatch[key] = body[key];
  };
  copy('work_start');
  copy('work_end');
  copy('work_days');
  copy('home_location_text');
  copy('home_lat');
  copy('home_lng');
  copy('work_location_text');
  copy('work_lat');
  copy('work_lng');

  const answers = body.onboarding_answers !== undefined
    ? sanitizeOnboardingAnswers(body.onboarding_answers)
    : null;
  let profile: UserProfile | null = null;

  if (answers) {
    // Answers are the source of truth. Derive the flat columns and planning
    // priors on the server so they always match the saved answers.
    profile = profileFromAnswers(answers);
    profilePatch.onboarding_answers = answers;
    profilePatch.role = answers.role;
    profilePatch.work_type = answers.workType ?? null;
    profilePatch.carry_style = answers.carryStyle;
    profilePatch.day_shape = dayShapeColumn(answers);
    Object.assign(profilePatch, settingsPatchFromProfile(profile));
  } else {
    // Backward-compatible flat payload (older clients).
    copy('onboarding_answers');
    copy('role');
    copy('work_type');
    copy('carry_style');
    copy('day_shape');
    copy('soft_cost_scale');
    copy('same_day_protection');
    copy('jobs_emphasis');
    copy('travel_emphasis');
    copy('meetings_emphasis');
    copy('sort_mode');
  }

  if (Object.keys(profilePatch).length > 0) {
    const { error: profileError } = await supabaseAdmin
      .from('user_settings')
      .update(profilePatch)
      .eq('user_id', userId);
    if (profileError) {
      console.error('[complete-onboarding] profile patch failed', profileError);
      return NextResponse.json(
        { error: 'Your setup could not be saved completely. Nothing has been marked as finished; please try again.' },
        { status: 500 }
      );
    }
  }

  // 3) Only now mark onboarding complete and verify the persisted flag.
  const { error: flagError } = await supabaseAdmin
    .from('user_settings')
    .update({ onboarded: true })
    .eq('user_id', userId);
  if (flagError) {
    console.error('[complete-onboarding] set onboarded', flagError);
    return NextResponse.json({ error: 'Your profile was saved, but setup could not be completed. Please retry.' }, { status: 500 });
  }

  const { data: row, error: readError } = await supabaseAdmin
    .from('user_settings')
    .select('onboarded')
    .eq('user_id', userId)
    .maybeSingle();
  if (readError || row?.onboarded !== true) {
    console.error('[complete-onboarding] verify onboarded', readError);
    return NextResponse.json({ error: 'Your setup could not be verified. Please retry.' }, { status: 500 });
  }

  // 4) Seed role-matched example work. Best effort and idempotent: a failed
  // seed never fails completion and never strands the person before Today.
  let starterTaskCount = 0;
  if (answers && profile) {
    try {
      const seeded = await seedStarterPack(supabaseAdmin, userId, answers, profile);
      starterTaskCount = seeded.taskCount;
    } catch (e) {
      console.error('[complete-onboarding] starter pack', e);
    }
  }

  return NextResponse.json({
    ok: true,
    onboarded: true,
    profileSaved: true,
    starterTaskCount,
  });
}
