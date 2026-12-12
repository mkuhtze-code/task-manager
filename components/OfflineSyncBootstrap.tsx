'use client';

import { useEffect } from 'react';
import {
  registerTaskSyncHandler,
  registerTravelSyncHandler,
  startSyncOnReconnect,
} from '@/lib/offline';
import { registerJobSyncHandler, registerMeetingSyncHandler } from '@/lib/offline/entityBridges';

/**
 * Registers one replay handler per mutation family and resumes the queue when
 * the device comes back online. Mounted once by the app chrome so a change kept
 * on Jobs, Meetings, Today or Travel can sync from any surface.
 */
export function OfflineSyncBootstrap({ userId }: { userId: string | null }) {
  useEffect(() => {
    registerTaskSyncHandler();
    registerJobSyncHandler();
    registerMeetingSyncHandler();
    registerTravelSyncHandler();
    if (!userId) return;
    return startSyncOnReconnect(userId);
  }, [userId]);

  return null;
}
