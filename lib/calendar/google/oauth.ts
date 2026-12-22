import { createHash, randomBytes, timingSafeEqual } from 'crypto';

export const GOOGLE_CALENDAR_STATE_COOKIE = 'dokkit_google_calendar_state';
export const GOOGLE_CALENDAR_USER_COOKIE = 'dokkit_google_calendar_user';
export const GOOGLE_CALENDAR_VERIFIER_COOKIE = 'dokkit_google_calendar_verifier';
export const GOOGLE_CALENDAR_COOKIE_PATH = '/app/api/auth/google-calendar';
export const GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
export const GOOGLE_CALENDAR_SCOPES = [
  'openid',
  'email',
  GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE,
];

// A Google connection must carry both read-only Calendar scopes. Grants made
// with the old calendar.events write scope (or no Calendar scope) must be
// reconnected so Google issues the narrower grant.
export function hasGoogleCalendarReadOnlyScopes(scopes: string | null | undefined): boolean {
  const list = String(scopes || '').split(/\s+/).filter(Boolean);
  return list.includes(GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE)
    && list.includes(GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE);
}

export function googleCalendarRedirectUri(origin: string): string {
  const pinned = (process.env.GOOGLE_CALENDAR_REDIRECT_URI || '').trim();
  return pinned || `${origin}/app/api/auth/google-calendar/callback`;
}

export function googleCalendarCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: GOOGLE_CALENDAR_COOKIE_PATH,
    maxAge: 600,
  };
}

export function createGoogleState(): string {
  return randomBytes(32).toString('base64url');
}

export function encodeGoogleState(state: string, iat = Date.now()): string {
  return `${iat}.${state}`;
}

export function verifyGoogleState(cookie: string | null | undefined, state: string | null): boolean {
  if (!cookie || !state) return false;
  const dot = cookie.indexOf('.');
  if (dot < 1) return false;
  const issuedAt = Number(cookie.slice(0, dot));
  const expected = cookie.slice(dot + 1);
  const age = Date.now() - issuedAt;
  if (!Number.isFinite(issuedAt) || age < 0 || age > 600_000) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createCodeVerifier(): string {
  return randomBytes(48).toString('base64url');
}

export function codeChallengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function buildGoogleCalendarAuthUrl(input: {
  origin: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID || '');
  url.searchParams.set('redirect_uri', googleCalendarRedirectUri(input.origin));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_CALENDAR_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

type GoogleTokens = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

async function tokenRequest(body: URLSearchParams): Promise<GoogleTokens> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(
      response.status === 400 || response.status === 401
        ? 'Google authorization expired. Reconnect Google Calendar.'
        : `Google token request failed (${response.status})`
    );
  }
  return (await response.json()) as GoogleTokens;
}

export async function exchangeGoogleCalendarCode(input: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<GoogleTokens> {
  return tokenRequest(
    new URLSearchParams({
      code: input.code,
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirect_uri: input.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: input.codeVerifier,
    })
  );
}

export async function refreshGoogleCalendarToken(refreshToken: string): Promise<GoogleTokens> {
  return tokenRequest(
    new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    })
  );
}

export async function fetchGoogleProfile(
  accessToken: string
): Promise<{ sub: string; email: string }> {
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: 'Bearer ' + accessToken },
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Could not verify the Google account.');
  const profile = (await response.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
  };
  if (!profile.sub || !profile.email || profile.email_verified !== true) {
    throw new Error('Google account identity was incomplete or unverified.');
  }
  return { sub: profile.sub, email: profile.email };
}

export async function revokeGoogleToken(token: string): Promise<void> {
  const response = await fetch(
    'https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(token),
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    }
  );
  if (!response.ok) throw new Error('Google revoke failed');
}
