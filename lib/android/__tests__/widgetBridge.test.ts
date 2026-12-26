import { describe, expect, it } from 'vitest';
import {
  buildWidgetSessionPayload,
  getWidgetBridge,
  parseNativeWidgetSession,
  readNativeWidgetSession,
  shouldAdoptNativeSession,
  WIDGET_BRIDGE_KEY,
} from '@/lib/android/widgetBridge';

describe('Android widget session bridge helpers', () => {
  it('builds the native session payload from a Supabase session', () => {
    const payload = buildWidgetSessionPayload(
      {
        access_token: ' access-1 ',
        refresh_token: 'refresh-1',
        expires_at: 2000,
        user: { id: 'user-1' },
      },
      1000
    );
    expect(payload).toEqual({
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      expires_at: 2000,
      user_id: 'user-1',
    });
    expect(
      buildWidgetSessionPayload(
        { access_token: 'a', refresh_token: 'r', expires_in: 1800, user: { id: 'u' } },
        1000
      )
    ).toEqual({ access_token: 'a', refresh_token: 'r', expires_at: 2800, user_id: 'u' });
    expect(buildWidgetSessionPayload(null)).toBeNull();
    expect(buildWidgetSessionPayload({ access_token: 'a', user: { id: 'u' } })).toBeNull();
  });

  it('parses a native session and rejects malformed values', () => {
    expect(
      parseNativeWidgetSession(
        JSON.stringify({
          access_token: 'a',
          refresh_token: 'r',
          expires_at: 2000,
          user_id: 'u1',
        })
      )
    ).toEqual({ access_token: 'a', refresh_token: 'r', expires_at: 2000, user_id: 'u1' });
    expect(parseNativeWidgetSession('null')).toBeNull();
    expect(parseNativeWidgetSession('not json')).toBeNull();
    expect(parseNativeWidgetSession(JSON.stringify({ access_token: 'a', refresh_token: 'r' }))).toBeNull();
  });

  it('adopts a native session only when it is newer for the same account', () => {
    const web = {
      access_token: 'web',
      refresh_token: 'r-web',
      expires_at: 1000,
      user_id: 'user-1',
    };
    const newerNative = {
      access_token: 'native',
      refresh_token: 'r-native',
      expires_at: 4000,
      user_id: 'user-1',
    };
    expect(shouldAdoptNativeSession(web, newerNative)).toBe(true);
    expect(
      shouldAdoptNativeSession(web, { ...newerNative, expires_at: 1020 })
    ).toBe(false);
    expect(
      shouldAdoptNativeSession(web, { ...newerNative, user_id: 'user-2' })
    ).toBe(false);
    expect(shouldAdoptNativeSession(web, { ...newerNative, access_token: 'web' })).toBe(false);
    expect(shouldAdoptNativeSession(web, null)).toBe(false);
  });

  it('reads the current native session through the bridge without throwing', () => {
    const bridge = {
      publishSession: () => {},
      currentSession: () =>
        JSON.stringify({
          access_token: 'a',
          refresh_token: 'r',
          expires_at: 2000,
          user_id: 'u1',
        }),
      refresh: () => {},
      clearSession: () => {},
    };
    expect(readNativeWidgetSession(bridge)?.user_id).toBe('u1');
    expect(
      readNativeWidgetSession({
        ...bridge,
        currentSession: () => {
          throw new Error('gone');
        },
      })
    ).toBeNull();
    expect(readNativeWidgetSession(null)).toBeNull();
  });

  it('finds the bridge only inside the Android shell', () => {
    expect(getWidgetBridge()).toBeNull();
    const host = globalThis as unknown as Record<string, unknown>;
    host.window = host.window ?? {};
    const fakeBridge = {
      publishSession: () => {},
      currentSession: () => 'null',
      refresh: () => {},
      clearSession: () => {},
    };
    (host.window as Record<string, unknown>)[WIDGET_BRIDGE_KEY] = fakeBridge;
    expect(getWidgetBridge()).toBe(fakeBridge);
    delete (host.window as Record<string, unknown>)[WIDGET_BRIDGE_KEY];
    expect(getWidgetBridge()).toBeNull();
    delete host.window;
  });
});
