import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const PAGES: { title: string; href: string; group: string }[] = [
  { title: 'Overview', href: '/admin', group: 'Overview' },
  { title: 'Users', href: '/admin/users', group: 'Users' },
  { title: 'Teams', href: '/admin/teams', group: 'Users' },
  { title: 'Support tools', href: '/admin/support', group: 'Users' },
  { title: 'Usage analytics', href: '/admin/usage', group: 'Product' },
  { title: 'Plans and credits', href: '/admin/plans', group: 'Product' },
  { title: 'System settings', href: '/admin/system-settings', group: 'Configuration' },
  { title: 'Feature flags', href: '/admin/feature-flags', group: 'Configuration' },
  { title: 'Announcements', href: '/admin/announcements', group: 'Configuration' },
  { title: 'Audit log', href: '/admin/audit-log', group: 'Configuration' },
  { title: 'Activity', href: '/admin/activity', group: 'Users' },
  { title: 'Feedback', href: '/admin/feedback', group: 'Users' },
  { title: 'Errors', href: '/admin/errors', group: 'Operations' },
];

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase().slice(0, 80);
  if (!q) return NextResponse.json({ pages: [], users: [], teams: [] });

  const pages = PAGES.filter((p) => p.title.toLowerCase().includes(q) || p.group.toLowerCase().includes(q)).slice(0, 5);

  let users: { id: string; label: string; sub: string }[] = [];
  let teams: { id: string; label: string; sub: string }[] = [];

  try {
    const { users: all } = await loadAdminUsers();
    users = all
      .filter((u) => (u.email || '').toLowerCase().includes(q) || u.id.toLowerCase().includes(q))
      .slice(0, 5)
      .map((u) => ({ id: u.id, label: u.email || u.id, sub: `${u.role} · ${u.plan}` }));

    const { data } = await supabaseAdmin.from('teams').select('id, name').ilike('name', `%${q}%`).limit(5);
    teams = (data || []).map((t: any) => ({ id: t.id, label: t.name, sub: 'Team' }));
  } catch {
    // Search still returns pages when user or team reads fail.
  }

  await writeAdminAudit({
    actorId: access.userId,
    action: 'search.query',
    metadata: { query: q, users: users.length, teams: teams.length },
  });

  return NextResponse.json({ pages, users, teams });
}
