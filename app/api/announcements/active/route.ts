import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { announcementIsLive } from '@/lib/admin/consoleData';

/**
 * The newest live announcement for signed-in app users.
 * Reads the announcements_enabled flag first, so turning the flag off in
 * the admin console hides the banner for everyone. Returns text only.
 */
export async function GET(req: Request) {
  const auth = await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const { data: flag, error: flagError } = await supabaseAdmin
      .from('admin_feature_flags')
      .select('enabled')
      .eq('key', 'announcements_enabled')
      .maybeSingle();
    if (flagError || !flag || flag.enabled !== true) {
      return NextResponse.json({ announcement: null });
    }

    const { data, error } = await supabaseAdmin
      .from('admin_announcements')
      .select('id, title, body, tone, active, starts_at, ends_at')
      .eq('active', true)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error || !data) return NextResponse.json({ announcement: null });

    const now = Date.now();
    const live = (data as any[]).find((row) => announcementIsLive(row, now));
    if (!live) return NextResponse.json({ announcement: null });

    return NextResponse.json({
      announcement: {
        id: live.id,
        title: live.title,
        body: live.body,
        tone: live.tone === 'warning' ? 'warning' : 'info',
      },
    });
  } catch {
    return NextResponse.json({ announcement: null });
  }
}
