/**
 * Read-only views of mutations still waiting on the server.
 * Kept separate from the replay handlers so a surface can render a queued row
 * without pulling the database client into its module graph.
 */

import type { Job } from '@/lib/jobTypes';
import { loadQueue } from './queue';

export function queuedJobs(userId: string): Job[] {
  const rows = new Map<string, Job>();
  const ops = loadQueue(userId)
    .filter(
      (op) =>
        op.entity === 'job' &&
        (op.status === 'pending' || op.status === 'syncing' || op.status === 'failed')
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const op of ops) {
    const id = String(op.entityId || op.payload.id || '');
    if (!id) continue;
    if (op.action === 'delete') {
      rows.delete(id);
      continue;
    }
    const payload = op.payload;
    rows.set(id, {
      id,
      user_id: String(payload.user_id ?? userId),
      name: String(payload.name ?? 'Job'),
      client: (payload.client as string | null) ?? null,
      location_text: (payload.location_text as string | null) ?? null,
      lat: (payload.lat as number | null) ?? null,
      lng: (payload.lng as number | null) ?? null,
      scheduled_date: (payload.scheduled_date as string | null) ?? null,
      created_at: op.createdAt,
    } as unknown as Job);
  }
  return [...rows.values()];
}
