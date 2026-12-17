import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { parsePage } from '@/lib/admin/guards';
import { filterAndSortUsers, type AdminUserRow } from '@/lib/admin/consoleData';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  const params = req.nextUrl.searchParams;
  const filters = {
    search: params.get('search') || '',
    role: params.get('role') || 'all',
    plan: params.get('plan') || 'all',
    team: params.get('team') || 'all',
    status: params.get('status') || 'all',
    sort: params.get('sort') || 'createdAt',
    dir: params.get('dir') || 'desc',
    page: parsePage(params.get('page'), 1, 1, 100000),
    pageSize: parsePage(params.get('pageSize'), 25, 1, 100),
  };

  try {
    const { users, error } = await loadAdminUsers();
    if (error) return NextResponse.json({ error }, { status: 500 });

    const result = filterAndSortUsers(users as AdminUserRow[], filters);
    const teamOptions = new Map<string, string>();
    for (const u of users) for (const t of u.teams) teamOptions.set(t.id, t.name);

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.list',
      metadata: {
        search: filters.search || null,
        role: filters.role,
        plan: filters.plan,
        team: filters.team,
        status: filters.status,
        page: result.page,
        returned: result.users.length,
      },
    });

    return NextResponse.json({
      users: result.users,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      pageCount: result.pageCount,
      teamOptions: [...teamOptions.entries()].map(([id, name]) => ({ id, name })),
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:users:list', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load users.' }, { status: 500 });
  }
}
