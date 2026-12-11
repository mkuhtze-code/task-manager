import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { encryptGoogleDriveToken, googleDriveCookieOptions, googleDriveRedirectUri, GOOGLE_DRIVE_COOKIE_PATH, GOOGLE_DRIVE_SCOPES, GOOGLE_DRIVE_STATE_COOKIE, GOOGLE_DRIVE_USER_COOKIE, verifyGoogleDriveState } from '@/lib/googleDrive/oauth';
import { verifyOAuthUserId } from '@/lib/calendar/tokens';
import { checkRateLimit, getClientIp } from '@/lib/ratelimit';
import { API_BASE_PATH } from '@/lib/authedFetch';
import { logError } from '@/lib/logError';
export async function GET(req: NextRequest) {
 const preferences = req.nextUrl.origin + API_BASE_PATH + '/connections';
 const clear = (res: NextResponse) => { for (const name of [GOOGLE_DRIVE_STATE_COOKIE, GOOGLE_DRIVE_USER_COOKIE]) res.cookies.set(name, '', { ...googleDriveCookieOptions(), maxAge: 0, path: GOOGLE_DRIVE_COOKIE_PATH }); return res; };
 const { allowed } = await checkRateLimit('ip:' + getClientIp(req) + ':google-drive-callback');
 if (!allowed) return clear(NextResponse.redirect(preferences + '?drive=error'));
 const state = req.nextUrl.searchParams.get('state'), code = req.nextUrl.searchParams.get('code');
 const userId = verifyOAuthUserId(req.cookies.get(GOOGLE_DRIVE_USER_COOKIE)?.value), stateCookie = req.cookies.get(GOOGLE_DRIVE_STATE_COOKIE)?.value;
 if (req.nextUrl.searchParams.has('error')) return clear(NextResponse.redirect(preferences + '?drive=denied'));
 if (!userId || !code || !verifyGoogleDriveState(stateCookie, state)) return clear(NextResponse.redirect(preferences + '?drive=invalid_state'));
 const redirectUri = googleDriveRedirectUri(req.nextUrl.origin);
 console.info('[google-drive-callback] redirect_uri=' + redirectUri);
 try {
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID || '', client_secret: process.env.GOOGLE_CLIENT_SECRET || '', redirect_uri: redirectUri, grant_type: 'authorization_code' }), signal: AbortSignal.timeout(12000), cache: 'no-store' });
  if (!tokenResponse.ok) throw new Error('Google token exchange failed (' + tokenResponse.status + ')');
  const tokens = await tokenResponse.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!tokens.access_token) throw new Error('Google did not return an access token');
  const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: 'Bearer ' + tokens.access_token }, signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!profileResponse.ok) throw new Error('Could not verify Google account identity');
  const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean };
  if (!profile.sub || !profile.email || profile.email_verified !== true) throw new Error('Google account identity was incomplete or unverified');
  const { data: existing, error: lookupError } = await supabaseAdmin.from('google_drive_connections').select('id, refresh_token').eq('user_id', userId).eq('provider_account_id', profile.sub).maybeSingle();
  if (lookupError) throw lookupError;
  const refreshToken = tokens.refresh_token ? encryptGoogleDriveToken(tokens.refresh_token) : existing?.refresh_token;
  if (!refreshToken) throw new Error('Google did not provide offline access. Revoke Dokkit access in Google Account settings and reconnect.');
  const { error: saveError } = await supabaseAdmin.from('google_drive_connections').upsert({ user_id: userId, provider_account_id: profile.sub, connected_email: profile.email, access_token: encryptGoogleDriveToken(tokens.access_token), refresh_token: refreshToken, expires_at: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null, scopes: tokens.scope || GOOGLE_DRIVE_SCOPES.join(' '), connection_status: 'connected', last_error: null, updated_at: new Date().toISOString() }, { onConflict: 'user_id,provider_account_id' });
  if (saveError) throw saveError;
  return clear(NextResponse.redirect(preferences + '?drive=connected'));
 } catch (error) {
  await logError('server', 'google-drive-oauth-callback', error, { stage: 'exchange-and-store', redirectUri }, userId);
  return clear(NextResponse.redirect(preferences + '?drive=error'));
 }
}
