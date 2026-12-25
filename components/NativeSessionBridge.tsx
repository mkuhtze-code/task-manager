'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import {
  applyNativeAuthPayload,
  readNativeAuthPayload,
} from '@/lib/android/nativeSession';

/**
 * Receives the Supabase session that the Android shell hands to the WebView
 * after Google sign-in or a magic link. Runs once at the app boundary so the
 * session is ready before any page asks for it.
 */
export default function NativeSessionBridge() {
  useEffect(() => {
    let cancelled = false;

    async function consume() {
      const payload = readNativeAuthPayload();
      if (!payload) return;
      let result: { ok: boolean; error?: string };
      try {
        result = await applyNativeAuthPayload(payload, supabase.auth);
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error.message : 'Session handoff failed.' };
      }
      if (!result.ok && !cancelled && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('dokkit-auth-return'));
      }
    }

    void consume();
    const onNativeSession = () => {
      void consume();
    };
    window.addEventListener('dokkit-native-session', onNativeSession);
    return () => {
      cancelled = true;
      window.removeEventListener('dokkit-native-session', onNativeSession);
    };
  }, []);

  return null;
}
