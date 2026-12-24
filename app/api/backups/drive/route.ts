import { NextRequest, NextResponse } from 'next/server';
import { logError } from '@/lib/logError';
import { isCronRequest } from '@/lib/admin/errorDigest';
import { runConfiguredDriveBackup } from '@/lib/backups/driveBackupRunner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');
  if (cronSecret) {
    if (authHeader === 'Bearer ' + cronSecret) return true;
  } else if (isCronRequest(req)) {
    return true;
  }
  const checkSecret = process.env.CRON_CHECK_SECRET;
  if (checkSecret && req.nextUrl.searchParams.get('secret') === checkSecret) return true;
  return false;
}

/** Vercel cron entry after the nightly Supabase Storage backup (03:00 UTC). */
export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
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
