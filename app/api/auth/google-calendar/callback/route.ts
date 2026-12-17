import { NextRequest, NextResponse } from 'next/server';
import { API_BASE_PATH } from '@/lib/authedFetch';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit, getClientIp } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { verifyOAuthUserId } from '@/lib/calendar/tokens';
import {
  exchangeGoogleCalendarCode,
  fetchGoogleProfile,
  googleCalendarCookieOptions,
  googleCalendarRedirectUri,
  GOOGLE_CALENDAR_SCOPES,
  GOOGLE_CALENDAR_STATE_COOKIE,
  GOOGLE_CALENDAR_USER_COOKIE,
  GOOGLE_CALENDAR_VERIFIER_COOKIE,
  verifyGoogleState,
} from '@/lib/calendar/google/oauth';
import { upsertConnection } from '@/lib/calendar/store';
import { seedConnectionCalendars, syncConnection } from '@/lib/calendar/sync';

export async function GET(req: NextRequest) {
  const connectionsUrl = `${req.nextUrl.origin}${API_BASE_PATH}/connections`;
  const clear = (response: NextResponse) => {
    for (const name of [
      GOOGLE_CALENDAR_STATE_COOKIE,
      GOOGLE_CALENDAR_USER_COOKIE,
      GOOGLE_CALENDAR_VERIFIER_COOKIE,
    ]) {
      response.cookies.set(name, '', {
        ...googleCalendarCookieOptions(),
        maxAge: 0,
        path: '/app/api/auth/google-calendar',
      });
    }
    return response;
  };

  const { allowed } = await checkRateLimit(`ip:${getClientIp(req)}:google-calendar-callback`);
  if (!allowed) return clear(NextResponse.redirect(`${connectionsUrl}?calendar=error`));

  const state = req.nextUrl.searchParams.get('state');
  const code = req.nextUrl.searchParams.get('code');
  const stateCookie = req.cookies.get(GOOGLE_CALENDAR_STATE_COOKIE)?.value;
  const verifier = req.cookies.get(GOOGLE_CALENDAR_VERIFIER_COOKIE)?.value;
  const userId = verifyOAuthUserId(req.cookies.get(GOOGLE_CALENDAR_USER_COOKIE)?.value);

  if (req.nextUrl.searchParams.has('error')) {
    return clear(NextResponse.redirect(`${connectionsUrl}?calendar=denied`));
  }
  if (!userId || !code || !verifier || !verifyGoogleState(stateCookie, state)) {
    return clear(NextResponse.redirect(`${connectionsUrl}?calendar=invalid_state`));
  }
  const gate = await assertCanUseFeature(userId, 'calendar');
  if (!gate.ok) return clear(NextResponse.redirect(`${connectionsUrl}?calendar=plan_required`));

  try {
    const redirectUri = googleCalendarRedirectUri(req.nextUrl.origin);
    const tokens = await exchangeGoogleCalendarCode({ code, redirectUri, codeVerifier: verifier });
    if (!tokens.access_token) throw new Error('Google returned no access token.');
    const profile = await fetchGoogleProfile(tokens.access_token);

    const { data: existing, error: lookupError } = await (await import('@/lib/supabaseAdmin'))
      .supabaseAdmin.from('calendar_connections')
      .select('refresh_token')
      .eq('user_id', userId)
      .eq('provider', 'google')
      .eq('provider_account_id', profile.sub)
      .maybeSingle();
    if (lookupError) throw lookupError;

    let refreshToken = tokens.refresh_token || null;
    if (!refreshToken && existing?.refresh_token) {
      const { decryptToken, encryptToken } = await import('@/lib/calendar/tokens');
      refreshToken = encryptToken(decryptToken(existing.refresh_token));
    }
    if (!refreshToken) {
      throw new Error('Google did not provide offline access. Remove Dokkit from your Google account permissions, then reconnect.');
    }

    const connection = await upsertConnection({
      userId,
      provider: 'google',
      providerAccountId: profile.sub,
      connectedEmail: profile.email,
      accessToken: tokens.access_token,
      refreshToken,
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null,
      scopes: tokens.scope || GOOGLE_CALENDAR_SCOPES.join(' '),
    });

    try {
      await seedConnectionCalendars(connection);
    } catch (seedError) {
      await logError('server', 'google-calendar-oauth-callback', seedError, { stage: 'seed-calendars' }, userId);
    }

    let result = 'connected';
    try {
      const outcome = await syncConnection(connection, { force: true });
      if (outcome.status === 'failed') {
        result = 'connected_sync_error';
        await logError('server', 'google-calendar-oauth-callback', new Error(outcome.error), {
          stage: 'initial-sync',
          connectionId: connection.id,
        }, userId);
      }
    } catch (syncError) {
      result = 'connected_sync_error';
      await logError('server', 'google-calendar-oauth-callback', syncError, {
        stage: 'initial-sync',
        connectionId: connection.id,
      }, userId);
    }
    return clear(NextResponse.redirect(`${connectionsUrl}?calendar=${result}`));
  } catch (error) {
    await logError('server', 'google-calendar-oauth-callback', error, { stage: 'exchange' }, userId);
    return clear(NextResponse.redirect(`${connectionsUrl}?calendar=error`));
  }
}
