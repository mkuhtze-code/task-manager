'use client';

import { useEffect, useState } from 'react';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';
import {
  getOfflineSnapshot,
  offlineStatusLabel,
  subscribeOnline,
  flushSyncQueue,
  type OfflineSyncSnapshot,
} from '@/lib/offline';

export function useOfflineStatus(userId: string | null | undefined) {
  const [snap, setSnap] = useState<OfflineSyncSnapshot>(() =>
    getOfflineSnapshot(userId || 'anon')
  );

  const uid = userId || 'anon';
  useEffect(() => {
    const refresh = () => setSnap(getOfflineSnapshot(uid));
    refresh();
    const unsub = subscribeOnline(() => {
      refresh();
      if (userId) void flushSyncQueue(userId).then(refresh);
    });
    const onFlushed = () => refresh();
    window.addEventListener('dokkit:sync-flushed', onFlushed);
    return () => {
      unsub();
      window.removeEventListener('dokkit:sync-flushed', onFlushed);
    };
  }, [uid, userId]);

  // Queued-count polling pauses while hidden and catches up on return.
  useVisibleInterval(() => setSnap(getOfflineSnapshot(uid)), 5000);

  const retrySync = () => {
    const uid = userId || 'anon';
    if (!userId) return;
    void flushSyncQueue(uid).then(() => setSnap(getOfflineSnapshot(uid)));
  };

  return {
    ...snap,
    label: offlineStatusLabel(snap),
    retrySync,
  };
}
