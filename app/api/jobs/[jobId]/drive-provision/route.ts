import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';
import { ensureDriveFolder } from '@/lib/googleDrive/files';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import {
  buildDriveProvisionPlan,
  resolveDriveRoute,
  type DriveFolderNode,
  type DriveRoutingRule,
} from '@/lib/jobs/googleDriveConfig';

export const runtime = 'nodejs';

type RootRow = { id: string; name: string; folder_id: string; drive_id: string | null; connection_id: string; location_kind: string };
type TemplateRow = { id: string; name: string; version: number; folder_layout: unknown };

function jobIdFrom(request: NextRequest): string | null {
  return request.nextUrl.pathname.match(/\/api\/jobs\/([^/]+)\/drive-provision\/?$/)?.[1] ?? null;
}

async function loadConfiguration(userId: string) {
  const [rulesResult, rootsResult, templatesResult] = await Promise.all([
    supabaseAdmin.from('drive_routing_rules')
      .select('id,priority,match_criteria,root_id,template_id,is_enabled')
      .eq('user_id', userId).eq('is_enabled', true).order('priority'),
    supabaseAdmin.from('drive_roots')
      .select('id,name,folder_id,drive_id,connection_id,location_kind,is_active')
      .eq('user_id', userId).eq('is_active', true).order('created_at'),
    supabaseAdmin.from('drive_folder_templates')
      .select('id,name,version,folder_layout')
      .eq('user_id', userId).eq('is_active', true).order('created_at'),
  ]);
  if (rulesResult.error || rootsResult.error || templatesResult.error) return null;
  return {
    rules: (rulesResult.data ?? []).map((row): DriveRoutingRule => ({
      id: row.id,
      priority: row.priority,
      criteria: (row.match_criteria ?? {}) as DriveRoutingRule['criteria'],
      rootId: row.root_id,
      templateId: row.template_id,
      enabled: row.is_enabled !== false,
    })),
    roots: (rootsResult.data ?? []) as RootRow[],
    templates: (templatesResult.data ?? []) as TemplateRow[],
  };
}

function publicRoots(roots: RootRow[]) {
  return roots.map((root) => ({ id: root.id, name: root.name, location_kind: root.location_kind }));
}
function publicTemplates(templates: TemplateRow[]) {
  return templates.map((template) => ({
    id: template.id,
    name: template.name,
    version: template.version,
    folder_count: Array.isArray(template.folder_layout) ? template.folder_layout.length : 0,
  }));
}
function layoutOf(template: TemplateRow | null): DriveFolderNode[] {
  return template && Array.isArray(template.folder_layout) ? (template.folder_layout as DriveFolderNode[]) : [];
}

/** Preview: resolves the Job's route and returns the folder plan. Nothing is created. */
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const jobId = jobIdFrom(request);
  if (!jobId) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });

  const { data: job } = await supabaseAdmin.from('jobs')
    .select('id,name,client,location_text').eq('id', jobId).eq('user_id', auth.userId).maybeSingle();
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

  const configuration = await loadConfiguration(auth.userId);
  if (!configuration) return NextResponse.json({ error: 'Drive configuration could not be loaded.' }, { status: 503 });

  const chosenRootId = request.nextUrl.searchParams.get('rootId') || '';
  const chosenTemplateId = request.nextUrl.searchParams.get('templateId');
  const route = resolveDriveRoute(configuration.rules, {
    name: job.name,
    client: job.client,
    locationText: job.location_text,
  });
  const rootId = chosenRootId || route?.rootId || '';
  const root = configuration.roots.find((item) => item.id === rootId) ?? null;
  const templateId = chosenTemplateId === null ? (route?.templateId ?? null) : (chosenTemplateId || null);
  const template = configuration.templates.find((item) => item.id === templateId) ?? null;

  const { data: existingLink } = await supabaseAdmin.from('job_drive_links')
    .select('id,connection_id,root_id,template_id,drive_folder_id,drive_id,folder_name,link_mode,applied_template_version,last_verified_at')
    .eq('job_id', jobId).eq('user_id', auth.userId).order('created_at').limit(1).maybeSingle();

  const { validation, plan } = root
    ? buildDriveProvisionPlan({ jobName: job.name, rootId: root.id, templateId: template?.id ?? null, layout: layoutOf(template) })
    : { validation: { valid: true, errors: [] as string[] }, plan: null };

  return NextResponse.json({
    route,
    root: root ? { id: root.id, name: root.name, location_kind: root.location_kind } : null,
    template: template ? { id: template.id, name: template.name, version: template.version } : null,
    jobFolderName: plan?.jobFolderName ?? job.name,
    folders: plan?.folders ?? [],
    validation,
    roots: publicRoots(configuration.roots),
    templates: publicTemplates(configuration.templates),
    existingLink: existingLink ?? null,
  });
}

/** Confirm: creates the Job folder and layout, then links it. Repeatable without duplicates. */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const jobId = jobIdFrom(request);
  if (!jobId) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const requestedRootId = typeof body.rootId === 'string' ? body.rootId : '';
  const requestedTemplateId = typeof body.templateId === 'string' ? body.templateId : null;

  const { data: job } = await supabaseAdmin.from('jobs')
    .select('id,name,client,location_text').eq('id', jobId).eq('user_id', auth.userId).maybeSingle();
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

  const configuration = await loadConfiguration(auth.userId);
  if (!configuration) return NextResponse.json({ error: 'Drive configuration could not be loaded.' }, { status: 503 });

  const route = resolveDriveRoute(configuration.rules, {
    name: job.name,
    client: job.client,
    locationText: job.location_text,
  });
  const root = configuration.roots.find((item) => item.id === (requestedRootId || route?.rootId)) ?? null;
  if (!root) {
    return NextResponse.json({
      error: configuration.roots.length
        ? 'Choose a Drive root before creating the Job folder.'
        : 'Add a Drive root in Connections before creating the Job folder.',
    }, { status: 409 });
  }
  const template = configuration.templates.find((item) => item.id === (requestedTemplateId ?? route?.templateId)) ?? null;
  const { validation, plan } = buildDriveProvisionPlan({
    jobName: job.name,
    rootId: root.id,
    templateId: template?.id ?? null,
    layout: layoutOf(template),
  });
  if (!plan) return NextResponse.json({ error: 'Folder layout is invalid: ' + validation.errors.slice(0, 3).join(' · ') }, { status: 422 });

  try {
    const token = await getGoogleDriveAccessToken(auth.userId, root.connection_id);
    const jobFolder = await ensureDriveFolder(token, root.folder_id, plan.jobFolderName);
    const created: string[] = [];
    const reused: string[] = [];
    const resolved = new Map<string, string>();

    for (const folder of plan.folders) {
      if (!folder.name) return NextResponse.json({ error: 'A folder in this layout has no name.' }, { status: 422 });
      const parentId = folder.path.length
        ? resolved.get(folder.path.join('\u0000'))
        : jobFolder.folder.id;
      if (!parentId) {
        return NextResponse.json({ error: 'The folder layout could not be resolved. Save the layout again.' }, { status: 422 });
      }
      const ensured = await ensureDriveFolder(token, parentId, folder.name);
      resolved.set([...folder.path, folder.name].join('\u0000'), ensured.folder.id);
      (ensured.created ? created : reused).push([...folder.path, folder.name].join(' / '));
    }

    const now = new Date().toISOString();
    const { data: link, error: linkError } = await supabaseAdmin.from('job_drive_links').upsert({
      user_id: auth.userId,
      job_id: jobId,
      connection_id: root.connection_id,
      root_id: root.id,
      template_id: plan.templateId,
      drive_folder_id: jobFolder.folder.id,
      drive_id: jobFolder.folder.driveId ?? root.drive_id ?? null,
      folder_name: jobFolder.folder.name,
      link_mode: 'provisioned',
      applied_template_version: template?.version ?? null,
      last_verified_at: now,
      updated_at: now,
    }, { onConflict: 'user_id,job_id,connection_id' })
      .select('id,connection_id,root_id,template_id,drive_folder_id,drive_id,folder_name,link_mode,applied_template_version,last_verified_at')
      .single();
    if (linkError || !link) return NextResponse.json({ error: 'The Drive folder was created but could not be linked to this Job.' }, { status: 503 });

    return NextResponse.json({
      link,
      createdFolders: created,
      reusedFolders: reused,
      jobFolderCreated: jobFolder.created,
      webViewLink: 'https://drive.google.com/drive/folders/' + encodeURIComponent(jobFolder.folder.id),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Google Drive provisioning failed.';
    return NextResponse.json({
      error: /reconnect/i.test(message)
        ? 'Google Drive needs to be reconnected before folders can be created.'
        : /403|insufficient|permission/i.test(message)
          ? 'The connected Google account cannot create folders in this root.'
          : 'Google Drive could not create the Job folder right now.',
    }, { status: 502 });
  }
}
