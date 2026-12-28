import { NextRequest, NextResponse } from 'next/server';
import { syncAllConnections } from '@/lib/calendar/sync';
import { logError } from '@/lib/logError';

// Cron-synced calendar endpoint. Same pattern as check-task-timers: a GET
// guarded by Authorization: Bearer <CRON_CHECK_SECRET or CRON_SECRET>.
// Query-string secrets are not accepted.
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization') ?? '';
  const expected = [process.env.CRON_CHECK_SECRET, process.env.CRON_SECRET].filter(Boolean) as string[];
  if (expected.length === 0 || !expected.some((secret) => authHeader === `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const batch = await syncAllConnections();
    return NextResponse.json({
      checked: batch.checked,
      synced: batch.synced,
      errors: batch.errors.map((e) => e.message),
    });
  } catch (error) {
    await logError('server', 'calendar:sync-cron', error, {
      stage: 'sync-all',
    });
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 });
  }
}