import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { googleDriveRedirectUri, googleDriveRedirectUriIsPinned } from '@/lib/googleDrive/oauth';

// Ask Google directly whether this deployment's OAuth client accepts the
// callback address. The token endpoint checks the client and the redirect URI
// before it looks at the code, so a fake code is enough to learn the answer:
//   invalid_grant          -> client ID, secret and redirect URI all agree
//   redirect_uri_mismatch  -> the address is not registered on that client
//   invalid_client         -> the secret does not belong to the client ID, or
//                             the client is not a Web application client
// The secret never leaves the server.
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

function consoleUrl(projectNumber: string) {
  return projectNumber
    ? 'https://console.cloud.google.com/apis/credentials?project=' + encodeURIComponent(projectNumber)
    : 'https://console.cloud.google.com/apis/credentials';
}

export async function GET(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit('user:' + auth.userId + ':google-drive-diagnose');
  if (!allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const redirectUri = googleDriveRedirectUri(req.nextUrl.origin);
  const credentialsUrl = consoleUrl((process.env.GOOGLE_DRIVE_PROJECT_NUMBER || '').trim());

  const base = { clientId, redirectUri, redirectUriPinned: googleDriveRedirectUriIsPinned(), consoleUrl: credentialsUrl };

  if (!clientId || !clientSecret) {
    const missing = [!clientId ? 'GOOGLE_CLIENT_ID' : '', !clientSecret ? 'GOOGLE_CLIENT_SECRET' : ''].filter(Boolean).join(' and ');
    return NextResponse.json({
      ...base,
      verdict: 'missing_config',
      message: 'This deployment is missing ' + missing + '. Set it in Vercel for Production, then redeploy.',
    });
  }

  let googleError = '';
  let googleDetail = '';
  try {
    const response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: 'dokkit-setup-check',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    });
    const body = await response.json().catch(() => ({})) as { error?: string; error_description?: string };
    googleError = body.error || (response.ok ? '' : 'status_' + response.status);
    googleDetail = body.error_description || '';
  } catch {
    return NextResponse.json({
      ...base,
      verdict: 'google_unreachable',
      message: 'The server could not reach Google. Try the check again in a minute.',
    });
  }

  if (googleError === 'invalid_grant') {
    return NextResponse.json({
      ...base,
      verdict: 'ready',
      googleError,
      message: 'Google accepts this client and this return address. The Google console is set up correctly. If Google still blocks sign-in, compare the address on the Google error page with the return address above, letter by letter. One host name or one trailing slash must not differ.',
    });
  }
  if (googleError === 'redirect_uri_mismatch') {
    return NextResponse.json({
      ...base,
      verdict: 'uri_not_registered',
      googleError,
      message: 'Google does not accept this return address for this OAuth client. Open the credential below and check three things: (1) the client ID is the one shown above, (2) its type is Web application, (3) the address above sits in Authorised redirect URIs, not in Authorised JavaScript origins. Save, wait five minutes, then try again.',
    });
  }
  if (googleError === 'invalid_client' || googleError === 'unauthorized_client') {
    return NextResponse.json({
      ...base,
      verdict: 'client_rejected',
      googleError,
      message: 'Google rejects these credentials. The client ID and the client secret in this deployment do not belong to the same OAuth client, or the client is not type Web application. Make a client of type Web application, copy its ID and secret into GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel, then redeploy.',
    });
  }
  return NextResponse.json({
    ...base,
    verdict: 'unexpected',
    googleError,
    googleDetail,
    message: 'Google returned an answer this check does not know: ' + (googleError || 'no error code') + '. Open the credential below and confirm it is a Web application client with the address above in Authorised redirect URIs.',
  });
}
