import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { cleanText, readJsonBody } from '@/lib/admin/guards';
import { announcementIsLive, validateAnnouncement } from '@/lib/admin/consoleData';
import { logError } from '@/lib/logError';

function shape(row: any, now = Date.now()) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    tone: row.tone === 'warning' ? 'warning' : 'info',
    active: row.active === true,
    startsAt: row.starts_at ?? null,
    endsAt: row.ends_at ?? null,
    live: announcementIsLive(
      { active: row.active === true, starts_at: row.starts_at ?? null, ends_at: row.ends_at ?? null },
      now
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  try {
    const { data, error } = await supabaseAdmin
      .from('admin_announcements')
      .select('id, title, body, tone, active, starts_at, ends_at, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100);
    await writeAdminAudit({ actorId: access.userId, action: 'announcements.list' });
    return NextResponse.json({
      announcements: error ? [] : (data || []).map((r: any) => shape(r)),
      persisted: !error,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:announcements:list', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load announcements.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const access = await requireAdmin(req, 'announcements.write');
  if (!access.ok) return access.response;
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });
  const check = validateAnnouncement(body);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  try {
    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from('admin_announcements')
      .insert({
        title: check.value.title,
        body: check.value.body,
        tone: check.value.tone,
        active: check.value.active,
        starts_at: check.value.startsAt,
        ends_at: check.value.endsAt,
        created_by: access.userId,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single();
    if (error || !data) {
      return NextResponse.json({ error: 'Could not save the announcement. Apply the admin console migrations first.' }, { status: 500 });
    }
    await writeAdminAudit({
      actorId: access.userId,
      action: 'announcements.create',
      targetType: 'announcement',
      targetId: data.id,
      targetLabel: check.value.title,
      before: null,
      after: check.value,
    });
    return NextResponse.json({ ok: true, announcement: shape(data) }, { status: 201 });
  } catch (error) {
    await logError('server', 'admin:announcements:create', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not save the announcement.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const access = await requireAdmin(req, 'announcements.write');
  if (!access.ok) return access.response;
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });
  const id = cleanText(body.id, 80);
  if (!id) return NextResponse.json({ error: 'An announcement is required.' }, { status: 400 });

  try {
    const { data: existing } = await supabaseAdmin
      .from('admin_announcements')
      .select('id, title, body, tone, active, starts_at, ends_at')
      .eq('id', id)
      .maybeSingle();
    if (!existing) return NextResponse.json({ error: 'That announcement was not found.' }, { status: 404 });

    const before = {
      title: existing.title,
      body: existing.body,
      tone: existing.tone,
      active: existing.active,
      startsAt: existing.starts_at,
      endsAt: existing.ends_at,
    };
    const merged = {
      title: body.title !== undefined ? body.title : existing.title,
      body: body.body !== undefined ? body.body : existing.body,
      tone: body.tone !== undefined ? body.tone : existing.tone,
      active: body.active !== undefined ? body.active : existing.active,
      startsAt: body.startsAt !== undefined ? body.startsAt : existing.starts_at,
      endsAt: body.endsAt !== undefined ? body.endsAt : existing.ends_at,
    };
    const check = validateAnnouncement(merged);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

    const { data, error } = await supabaseAdmin
      .from('admin_announcements')
      .update({
        title: check.value.title,
        body: check.value.body,
        tone: check.value.tone,
        active: check.value.active,
        starts_at: check.value.startsAt,
        ends_at: check.value.endsAt,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error || !data) return NextResponse.json({ error: 'Could not save the announcement.' }, { status: 500 });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'announcements.update',
      targetType: 'announcement',
      targetId: id,
      targetLabel: check.value.title,
      before,
      after: check.value,
    });
    return NextResponse.json({ ok: true, announcement: shape(data) });
  } catch (error) {
    await logError('server', 'admin:announcements:update', error, { id }, access.userId);
    return NextResponse.json({ error: 'Could not save the announcement.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const access = await requireAdmin(req, 'announcements.write');
  if (!access.ok) return access.response;
  const url = new URL(req.url);
  const body = await readJsonBody(req);
  const id = cleanText(body?.id ?? url.searchParams.get('id'), 80);
  if (!id) return NextResponse.json({ error: 'An announcement is required.' }, { status: 400 });

  try {
    const { data: existing } = await supabaseAdmin
      .from('admin_announcements')
      .select('id, title, body, tone, active')
      .eq('id', id)
      .maybeSingle();
    if (!existing) return NextResponse.json({ error: 'That announcement was not found.' }, { status: 404 });

    const { error } = await supabaseAdmin.from('admin_announcements').delete().eq('id', id);
    if (error) return NextResponse.json({ error: 'Could not delete the announcement.' }, { status: 500 });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'announcements.delete',
      targetType: 'announcement',
      targetId: id,
      targetLabel: existing.title,
      before: { title: existing.title, body: existing.body, tone: existing.tone, active: existing.active },
      after: null,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    await logError('server', 'admin:announcements:delete', error, { id }, access.userId);
    return NextResponse.json({ error: 'Could not delete the announcement.' }, { status: 500 });
  }
}
