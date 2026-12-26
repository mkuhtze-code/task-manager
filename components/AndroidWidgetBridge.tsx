'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import {
  buildWidgetSessionPayload,
  getWidgetBridge,
  readNativeWidgetSession,
  shouldAdoptNativeSession,
  WIDGET_REFRESH_MS,
} from '@/lib/android/widgetBridge';

/**
 * Keeps the Android home-screen widgets in step with the signed-in session.
 * It shares the current Supabase session with the native bridge, adopts a
 * session the native sync refreshed more recently, and asks the native side to
 * refresh widget data when the app becomes visible or the session changes.
 * Outside the Android shell it renders nothing and does nothing.
 */
export default function AndroidWidgetBridge() {
  useEffect(() => {
    const bridge = getWidgetBridge();
    if (!bridge || typeof window === 'undefined' || typeof document === 'undefined') return;
    let disposed = false;

    async function publishCurrent() {
      try {
        const { data } = await supabase.auth.getSession();
        const session = data.session;
        if (!session) {
          if (!disposed) {
            try {
              bridge!.clearSession();
            } catch {
              /* bridge gone */
            }
          }
          return;
        }
        const web = buildWidgetSessionPayload(session);
        if (!web) return;
        const native = readNativeWidgetSession(bridge);
        if (shouldAdoptNativeSession(web, native) && native) {
          const adopted = await supabase.auth.setSession({
            access_token: native.access_token,
            refresh_token: native.refresh_token,
          });
          if (!adopted.error) {
            const next = buildWidgetSessionPayload(adopted.data.session);
            if (next && !disposed) {
              try {
                bridge!.publishSession(JSON.stringify(next));
              } catch {
                /* bridge gone */
              }
            }
            return;
          }
        }
        if (!disposed) {
          try {
            bridge!.publishSession(JSON.stringify(web));
          } catch {
            /* bridge gone */
          }
        }
      } catch {
        /* a failed bridge call never affects the web app */
      }
    }

    function refreshWidgetData() {
      try {
        bridge!.refresh();
      } catch {
        /* bridge gone */
      }
    }

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return;
      // Let Supabase finish the auth callback before calling it again.
      window.setTimeout(() => {
        if (disposed) return;
        if (event === 'SIGNED_OUT' || !session) {
          try {
            bridge!.clearSession();
          } catch {
            /* bridge gone */
          }
          return;
        }
        void publishCurrent();
        refreshWidgetData();
      }, 0);
    });

    function onVisibilityOrFocus() {
      if (document.visibilityState !== 'visible') return;
      void publishCurrent();
      refreshWidgetData();
    }

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') onVisibilityOrFocus();
    }, WIDGET_REFRESH_MS);

    return () => {
      disposed = true;
      authSub.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
