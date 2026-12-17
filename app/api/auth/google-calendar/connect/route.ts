import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit } from '@/lib/ratelimit';
import { signOAuthUserId } from '@/lib/calendar/tokens';
import {
  buildGoogleCalendarAuthUrl,
  codeChallengeFor,
  createCodeVerifier,
  createGoogleState,
  encodeGoogleState,
  googleCalendarCookieOptions,
  googleCalendarRedirectUri,
  GOOGLE_CALENDAR_STATE_COOKIE,
  GOOGLE_CALENDAR_USER_COOKIE,
  GOOGLE_CALENDAR_VERIFIER_COOKIE,
} from '@/lib/calendar/google/oauth';

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const { allowed } = await checkRateLimit(`user:${auth.userId}:google-calendar-connect`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  const missing = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'CALENDAR_TOKEN_ENCRYPTION_KEY'].filter(
    (name) => !process.env[name]
  );
  if (missing.length > 0) {
    return NextResponse.json(
      { error: 'Google Calendar is not configured on this deployment. Ask the owner to add the Google keys.' },
      { status: 503 }
    );
  }

  const state = createGoogleState();
  const verifier = createCodeVerifier();
  const url = buildGoogleCalendarAuthUrl({
    origin: req.nextUrl.origin,
    state,
    codeChallenge: codeChallengeFor(verifier),
  });
  const response = NextResponse.json({
    url,
    redirectUri: googleCalendarRedirectUri(req.nextUrl.origin),
  });
  const options = googleCalendarCookieOptions();
  response.cookies.set(GOOGLE_CALENDAR_STATE_COOKIE, encodeGoogleState(state), options);
  response.cookies.set(GOOGLE_CALENDAR_USER_COOKIE, signOAuthUserId(auth.userId), options);
  response.cookies.set(GOOGLE_CALENDAR_VERIFIER_COOKIE, verifier, options);
  return response;
}
