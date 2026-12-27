import { NextRequest, NextResponse } from 'next/server';
import { logError } from '@/lib/logError';
import { isCronAuthorized } from '@/lib/admin/errorDigest';
import { runConfiguredDriveBackup } from '@/lib/backups/driveBackupRunner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Vercel cron entry after the nightly Supabase Storage backup (03:00 UTC). */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await runConfiguredDriveBackup();
    if (result.ok) return NextResponse.json(result);
    return NextResponse.json(result, { status: result.status });
  } catch (error) {
    await logError('server', 'backups:drive:cron', error);
    return NextResponse.json({ error: 'Google Drive backup failed. Try again.' }, { status: 500 });
  }
}
