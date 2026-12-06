import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { createGoogleDriveState, encodeGoogleDriveState, googleDriveCookieOptions, googleDriveRedirectUri, GOOGLE_DRIVE_SCOPES, GOOGLE_DRIVE_STATE_COOKIE, GOOGLE_DRIVE_USER_COOKIE } from '@/lib/googleDrive/oauth';
export async function POST(req: NextRequest) {
 const auth = await verifyUser(req);
 if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
 const { allowed } = await checkRateLimit('user:' + auth.userId + ':google-drive-connect');
 if (!allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
 if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return NextResponse.json({ error: 'Google Drive connection is not configured on this deployment.' }, { status: 503 });
 const state = createGoogleDriveState();
 const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
 url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID);
 url.searchParams.set('redirect_uri', googleDriveRedirectUri(req.nextUrl.origin));
 url.searchParams.set('response_type', 'code');
 url.searchParams.set('scope', GOOGLE_DRIVE_SCOPES.join(' '));
 url.searchParams.set('access_type', 'offline');
 url.searchParams.set('prompt', 'consent');
 url.searchParams.set('include_granted_scopes', 'true');
 url.searchParams.set('state', state);
 const response = NextResponse.json({ url: url.toString() }), options = googleDriveCookieOptions();
 response.cookies.set(GOOGLE_DRIVE_STATE_COOKIE, encodeGoogleDriveState(state), options);
 response.cookies.set(GOOGLE_DRIVE_USER_COOKIE, auth.userId, options);
 return response;
}
