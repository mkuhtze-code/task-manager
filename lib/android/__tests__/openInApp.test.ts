import { describe, expect, it } from 'vitest';
import {
  ANDROID_AUTH_RETURN_KEY,
  ANDROID_AUTH_RETURN_SCRIPT,
  DOKKIT_APP_PACKAGE,
  buildOpenInDokkitHref,
  hasAuthReturnParams,
  isAndroidBrowser,
  sessionHandoffUrl,
} from '@/lib/android/openInApp';

describe('Android browser sign-in return helpers', () => {
  it('detects an Android browser outside the native shell', () => {
    const androidChrome =
      'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
    expect(isAndroidBrowser(androidChrome, false)).toBe(true);
    expect(isAndroidBrowser(androidChrome, true)).toBe(false);
    expect(isAndroidBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', false)).toBe(false);
  });

  it('recognizes auth callback URLs, magic-link hashes and auth API paths', () => {
    expect(hasAuthReturnParams('https://www.dokkit.space/app#access_token=a&refresh_token=b')).toBe(true);
    expect(hasAuthReturnParams('https://www.dokkit.space/app?code=one-time')).toBe(true);
    expect(hasAuthReturnParams('https://www.dokkit.space/app/api/auth/google-calendar/callback?code=1')).toBe(true);
    expect(hasAuthReturnParams('https://www.dokkit.space/app/jobs')).toBe(false);
  });

  it('builds a dover and intent handoff that carries the full return URL', () => {
    const target = 'https://www.dokkit.space/app?code=one-time#access_token=a';
    const href = buildOpenInDokkitHref(target);
    expect(href.startsWith('intent://open?url=' + encodeURIComponent(target))).toBe(true);
    expect(href).toContain(`package=${DOKKIT_APP_PACKAGE}`);
    expect(href).toContain('scheme=dover');
    expect(href).toContain('S.browser_fallback_url=');
    expect(href).toContain(';end');
    expect(decodeURIComponent(href.split('url=')[1].split('#Intent;')[0])).toBe(target);
  });

  it('builds a session handoff URL with the magic-link fragment fields', () => {
    const url = sessionHandoffUrl('https://www.dokkit.space/app', {
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      expires_in: 3600,
      token_type: 'bearer',
    });
    expect(url).toBe(
      'https://www.dokkit.space/app#access_token=access-1&refresh_token=refresh-1&expires_in=3600&token_type=bearer&type=magiclink'
    );
    expect(sessionHandoffUrl('https://www.dokkit.space/app', null)).toBeNull();
  });

  it('captures the auth return URL before Supabase consumes it', () => {
    expect(ANDROID_AUTH_RETURN_SCRIPT).toContain(ANDROID_AUTH_RETURN_KEY);
    expect(ANDROID_AUTH_RETURN_SCRIPT).toContain('access_token|refresh_token|code');
    expect(ANDROID_AUTH_RETURN_SCRIPT).toContain('DokkitShareFilesNative');
    expect(ANDROID_AUTH_RETURN_SCRIPT).toContain('/api/auth/');
  });
});
