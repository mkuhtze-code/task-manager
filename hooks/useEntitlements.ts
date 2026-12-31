'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { authedGet } from '@/lib/authedFetch';
import { resolveEntitlements } from '@/lib/billing/entitlements';
import {
  loadCachedEntitlements,
  peekCachedEntitlements,
  peekLatestEntitlements,
} from '@/lib/billing/entitlementsCache';
import type { Entitlements } from '@/lib/billing/types';

const FALLBACK = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });

/**
 * Loads account_tier + billing_status and derives product entitlements.
 * Pass userId when known; omit to resolve from the current session.
 * Until loaded, treats as free (safe default). Owner status is decided by
 * the server from admins.role / server-only config, never from the email.
 */
export function useEntitlements(userId?: string | null): {
  entitlements: Entitlements;
  loading: boolean;
} {
  const initial =
    peekCachedEntitlements(userId) ??
    (userId === undefined ? peekLatestEntitlements() : null);
  const [entitlements, setEntitlements] = useState<Entitlements>(initial ?? FALLBACK);
  const [loading, setLoading] = useState(!initial);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      let uid = userId;
      if (uid === undefined) {
        const { data } = await supabase.auth.getSession();
        uid = data.session?.user?.id ?? null;
      }

      if (!uid) {
        if (!cancelled) {
          setEntitlements(FALLBACK);
          setLoading(false);
        }
        return;
      }

      const cached = peekCachedEntitlements(uid);
      if (cached) {
        if (!cancelled) {
          setEntitlements(cached);
          setLoading(false);
        }
        return;
      }

      if (!cancelled) setLoading(true);

      try {
        const next = await loadCachedEntitlements(uid, async () => {
          const [{ data }, ownerResult] = await Promise.all([
            supabase
              .from('user_settings')
              .select('account_tier, billing_status')
              .eq('user_id', uid)
              .maybeSingle(),
            authedGet<{ isOwner?: unknown }>('/api/entitlements/owner').catch(() => null),
          ]);
          const serverIsOwner =
            ownerResult?.ok === true && ownerResult.data?.isOwner === true;
          return resolveEntitlements({
            accountTier: data?.account_tier as string | undefined,
            billingStatus: data?.billing_status as string | undefined,
            userId: uid,
            isOwner: serverIsOwner,
          });
        });

        if (cancelled) return;
        setEntitlements(next);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setEntitlements(FALLBACK);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  return { entitlements, loading };
}
