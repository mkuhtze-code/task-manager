import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { GET as readDay } from '@/app/api/claude/v1/day/route';
import { POST as stageProposals } from '@/app/api/claude/v1/proposals/route';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';
import { POST as createJob } from '@/app/api/jobs/route';
import { POST as createMeeting } from '@/app/api/meetings/route';
import { POST as createTrip } from '@/app/api/trips/route';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export const runtime = 'nodejs';
const RESOURCE_METADATA_URL = 'https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp';
type McpScope = 'today:read' | 'tasks:read' | 'tasks:manage' | 'jobs:read' | 'jobs:manage' | 'meetings:read' | 'meetings:manage' | 'travel:read' | 'travel:manage' | 'inbox:read' | 'inbox:manage';
type McpTool = { name: string; requiredScope: McpScope; description: string; inputSchema: Record<string, unknown> };

// Explicit allow-list. Administrative, account, security and preference APIs are never proxied.
const tools: McpTool[] = [
  { name: 'dokkit_read_day', requiredScope: 'today:read', description: 'Read Today, open work, commitments and supported capacity.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location and scheduled date.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_create_job', requiredScope: 'jobs:manage', description: 'Create a job the user has explicitly asked you to create, using Dokkit’s existing job API and entitlement checks. This is a real write. Require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12} { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Record a meeting the user has explicitly asked you to create, using Dokkit’s existing meeting API and entitlement checks. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12} { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks with scheduling, estimate, job and status fields. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 } }, additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}
function challenge() {
  return new Headers({ 'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"', 'Cache-Control': 'no-store' });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function jsonRpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id, result });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.4.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools.filter((tool) => auth.scopes.includes(tool.requiredScope)).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');
  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) return toolError(rpc.id, 'This connection is not authorised for ' + tool.requiredScope + '.');
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
    if (name === 'dokkit_list_inbox') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      const { data, error, count } = await supabaseAdmin.from('integration_proposals')
        .select('id,source,raw_text,proposals,status,created_at,expires_at,approved_at', { count: 'exact' })
        .eq('user_id', auth.userId)
        .in('status', ['needs_review', 'approved'])
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      const batches = data ?? [];
      const batchIds = batches.map((batch) => batch.id);
      const { data: emailMessages, error: emailError } = batchIds.length
        ? await supabaseAdmin.from('inbound_messages')
            .select('id,proposal_batch_id,from_address,subject,received_at,status')
            .eq('user_id', auth.userId).in('proposal_batch_id', batchIds)
        : { data: [], error: null };
      if (emailError) throw emailError;
      return toolResult(rpc.id, {
        inboxCount: count ?? batches.length,
        returnedCount: batches.length,
        truncated: (count ?? batches.length) > batches.length,
        batches,
        emailMessages: emailMessages ?? [],
      });
    }
    if (name === 'dokkit_revise_inbox_proposal') {
      if (!hasOnlyKeys(args, ['batchId', 'proposalId', 'changes']) ||
          typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          typeof args.proposalId !== 'string' || !args.proposalId.trim() ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes)) {
        return toolError(rpc.id, 'Provide batchId, proposalId and a valid changes object.');
      }
      const changes = args.changes as Record<string, unknown>;
      const allowed = ['summary','surfaceDate','dueDate','intendedTime','estimateMins','jobId','locationText','existingTaskId'];
      if (!hasOnlyKeys(changes, allowed) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain only supported proposal fields.');
      if ('summary' in changes && (typeof changes.summary !== 'string' || !changes.summary.trim() || changes.summary.length > 500)) return toolError(rpc.id, 'summary must contain 1–500 characters.');
      for (const field of ['surfaceDate','dueDate'] as const) if (field in changes && changes[field] !== null && !validDate(changes[field])) return toolError(rpc.id, field + ' must be a valid YYYY-MM-DD date or null.');
      if ('intendedTime' in changes && changes.intendedTime !== null && (typeof changes.intendedTime !== 'string' || !/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(changes.intendedTime))) return toolError(rpc.id, 'intendedTime must be HH:mm or null.');
      if ('estimateMins' in changes && changes.estimateMins !== null && (!Number.isInteger(changes.estimateMins) || (changes.estimateMins as number) < 0 || (changes.estimateMins as number) > 1440)) return toolError(rpc.id, 'estimateMins must be 0–1440 or null.');
      if ('locationText' in changes && changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) return toolError(rpc.id, 'locationText must be at most 500 characters or null.');
      for (const field of ['jobId','existingTaskId'] as const) if (field in changes && changes[field] !== null && (typeof changes[field] !== 'string' || !(changes[field] as string).trim())) return toolError(rpc.id, field + ' must be a valid id or null.');
      if (typeof changes.jobId === 'string') {
        const { data, error } = await supabaseAdmin.from('jobs').select('id').eq('id', changes.jobId).eq('user_id', auth.userId).maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'jobId does not belong to this Dokkit workspace.');
      }
      if (typeof changes.existingTaskId === 'string') {
        const { data, error } = await supabaseAdmin.from('tasks').select('id').eq('id', changes.existingTaskId).eq('user_id', auth.userId).neq('status', 'done').maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'existingTaskId is not an open task in this Dokkit workspace.');
      }
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer editable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      let found = false;
      const proposals = (batch.proposals as CaptureProposalItem[]).map((proposal) => {
        if (proposal.proposalId !== args.proposalId) return proposal;
        found = true;
        if (proposal.status === 'created' || proposal.status === 'excluded') return proposal;
        const revised = { ...proposal, ...changes, status: 'pending' as const, error: null } as CaptureProposalItem;
        if (typeof changes.existingTaskId === 'string') revised.operation = 'update';
        return revised;
      });
      if (!found) return toolError(rpc.id, 'proposalId does not belong to this batch.');
      if (proposals.find((p) => p.proposalId === args.proposalId)?.status !== 'pending') return toolError(rpc.id, 'Created or dismissed proposals cannot be revised.');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'needs_review', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being revised. Refresh the Inbox.');
      return toolResult(rpc.id, { revised: true, batchId: saved.id, proposalId: args.proposalId, status: 'needs_review', changes });
    }
    if (name === 'dokkit_dismiss_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds']) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          !Array.isArray(args.proposalIds) || !args.proposalIds.length || args.proposalIds.length > 50 ||
          args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim())) return toolError(rpc.id, 'Provide a batchId and 1–50 proposalIds.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer dismissible.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Set((batch.proposals as CaptureProposalItem[]).map((p) => p.proposalId));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) =>
        ids.has(p.proposalId) && p.status !== 'created' ? { ...p, selected: false, status: 'excluded' as const } : p);
      const remaining = proposals.some((p) => p.status !== 'created' && p.status !== 'excluded');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: remaining ? 'needs_review' : 'cancelled', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being dismissed. Refresh the Inbox.');
      return toolResult(rpc.id, { dismissed: [...ids], batchStatus: remaining ? 'needs_review' : 'cancelled' });
    }
    if (name === 'dokkit_approve_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds','confirmed']) || typeof args.batchId !== 'string' ||
          !/^[0-9a-f-]{36}$/i.test(args.batchId) || !Array.isArray(args.proposalIds) || !args.proposalIds.length ||
          args.proposalIds.length > 50 || args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) ||
          args.confirmed !== true) return toolError(rpc.id, 'Approval requires batchId, 1–50 proposalIds and confirmed:true after an explicit user instruction.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,expires_at,proposals').eq('id', args.batchId).eq('user_id', auth.userId)
        .in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer approvable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Map((batch.proposals as CaptureProposalItem[]).map((p) => [p.proposalId, p]));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const blocked = [...ids].some((id) => known.get(id)?.blocked || known.get(id)?.status === 'excluded' || known.get(id)?.status === 'created');
      if (blocked) return toolError(rpc.id, 'Blocked, dismissed or already-created proposals cannot be approved. Revise or select eligible proposals.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) => p.status === 'created' || p.status === 'excluded'
        ? { ...p, selected: false } : { ...p, selected: ids.has(p.proposalId) });
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'approved', approved_at: new Date().toISOString() })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed before approval. Refresh the Inbox and try again.');
      const authorization = request.headers.get('authorization') || '';
      const headers = new Headers({ authorization, 'content-type': 'application/json' });
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(saved.id) + '/commit', request.url), {
        method: 'POST', headers, body: JSON.stringify({ confirmed: true }),
      }), { params: { proposalId: saved.id } });
      const result = await response.json();
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: true, batchId: saved.id, ...result }, content: [{ type: 'text', text: JSON.stringify({ approved: true, batchId: saved.id, ...result }) }] });
    }
    if (name === 'dokkit_list_tasks') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { tasks: data ?? [] });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,scheduled_date,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const start = new Date(args.startDate + 'T00:00:00.000Z').toISOString();
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', nextDay.toISOString()).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      return toolResult(rpc.id, { meetings: (data ?? []).map((meeting) => ({ ...meeting, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) })) });
    }
    if (name === 'dokkit_list_travel') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const { data: trips, error: tripError } = await supabaseAdmin.from('trips').select('id,name,start_date,end_date').eq('user_id', auth.userId).lte('start_date', args.endDate).gte('end_date', args.startDate).order('start_date', { ascending: true }).limit(100);
      if (tripError) throw tripError;
      const tripIds = (trips ?? []).map((trip) => trip.id);
      const { data: days, error: dayError } = tripIds.length ? await supabaseAdmin.from('trip_days').select('id,trip_id,date,day_start,day_end,arrival_time,departure_time').in('trip_id', tripIds).gte('date', args.startDate).lte('date', args.endDate).order('date', { ascending: true }) : { data: [], error: null };
      if (dayError) throw dayError;
      const dayIds = (days ?? []).map((day) => day.id);
      const { data: stops, error: stopError } = dayIds.length ? await supabaseAdmin.from('activities').select('id,trip_day_id,text,presence,status,order_index,location_text,job_id,drive_mins_to_next').eq('user_id', auth.userId).in('trip_day_id', dayIds).order('order_index', { ascending: true }) : { data: [], error: null };
      if (stopError) throw stopError;
      return toolResult(rpc.id, { trips: (trips ?? []).map((trip) => ({ ...trip, days: (days ?? []).filter((day) => day.trip_id === trip.id).map((day) => ({ ...day, stops: (stops ?? []).filter((stop) => stop.trip_day_id === day.id) })) })) });
    }
    const authorization = request.headers.get('authorization') || '';
    const headers = new Headers({ authorization, 'content-type': 'application/json' });
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone']) || !validDate(args.date) || typeof args.timeZone !== 'string') return toolError(rpc.id, 'A valid date and timeZone are required.');
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && (typeof args.startTime !== 'string' || Number.isNaN(Date.parse(args.startTime)))) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, durationMins: args.durationMins, startTime: args.startTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
    } else if (name === 'dokkit_create_trip') {
      const allowed = ['requestId','name','startDate','endDate','intent','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || (args.intent !== undefined && args.intent !== 'work' && args.intent !== 'personal') || args.confirmed !== true) return toolError(rpc.id, 'A valid requestId, trip name, date range and confirmed:true are required.');
      response = await createTrip(new NextRequest(new URL('/app/api/trips', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, startDate: args.startDate, endDate: args.endDate, intent: args.intent }) }));
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch (error) {
    console.error('[mcp] tool execution failed', error instanceof Error ? error.message : 'unknown error');
    return toolError(rpc.id, 'Dokkit tool execution failed.');
  }
} }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Record a meeting the user has explicitly asked you to create, using Dokkit’s existing meeting API and entitlement checks. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks with scheduling, estimate, job and status fields. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 } }, additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}
function challenge() {
  return new Headers({ 'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"', 'Cache-Control': 'no-store' });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function jsonRpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id, result });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.4.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools.filter((tool) => auth.scopes.includes(tool.requiredScope)).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');
  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) return toolError(rpc.id, 'This connection is not authorised for ' + tool.requiredScope + '.');
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
    if (name === 'dokkit_list_inbox') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      const { data, error, count } = await supabaseAdmin.from('integration_proposals')
        .select('id,source,raw_text,proposals,status,created_at,expires_at,approved_at', { count: 'exact' })
        .eq('user_id', auth.userId)
        .in('status', ['needs_review', 'approved'])
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      const batches = data ?? [];
      const batchIds = batches.map((batch) => batch.id);
      const { data: emailMessages, error: emailError } = batchIds.length
        ? await supabaseAdmin.from('inbound_messages')
            .select('id,proposal_batch_id,from_address,subject,received_at,status')
            .eq('user_id', auth.userId).in('proposal_batch_id', batchIds)
        : { data: [], error: null };
      if (emailError) throw emailError;
      return toolResult(rpc.id, {
        inboxCount: count ?? batches.length,
        returnedCount: batches.length,
        truncated: (count ?? batches.length) > batches.length,
        batches,
        emailMessages: emailMessages ?? [],
      });
    }
    if (name === 'dokkit_revise_inbox_proposal') {
      if (!hasOnlyKeys(args, ['batchId', 'proposalId', 'changes']) ||
          typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          typeof args.proposalId !== 'string' || !args.proposalId.trim() ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes)) {
        return toolError(rpc.id, 'Provide batchId, proposalId and a valid changes object.');
      }
      const changes = args.changes as Record<string, unknown>;
      const allowed = ['summary','surfaceDate','dueDate','intendedTime','estimateMins','jobId','locationText','existingTaskId'];
      if (!hasOnlyKeys(changes, allowed) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain only supported proposal fields.');
      if ('summary' in changes && (typeof changes.summary !== 'string' || !changes.summary.trim() || changes.summary.length > 500)) return toolError(rpc.id, 'summary must contain 1–500 characters.');
      for (const field of ['surfaceDate','dueDate'] as const) if (field in changes && changes[field] !== null && !validDate(changes[field])) return toolError(rpc.id, field + ' must be a valid YYYY-MM-DD date or null.');
      if ('intendedTime' in changes && changes.intendedTime !== null && (typeof changes.intendedTime !== 'string' || !/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(changes.intendedTime))) return toolError(rpc.id, 'intendedTime must be HH:mm or null.');
      if ('estimateMins' in changes && changes.estimateMins !== null && (!Number.isInteger(changes.estimateMins) || (changes.estimateMins as number) < 0 || (changes.estimateMins as number) > 1440)) return toolError(rpc.id, 'estimateMins must be 0–1440 or null.');
      if ('locationText' in changes && changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) return toolError(rpc.id, 'locationText must be at most 500 characters or null.');
      for (const field of ['jobId','existingTaskId'] as const) if (field in changes && changes[field] !== null && (typeof changes[field] !== 'string' || !(changes[field] as string).trim())) return toolError(rpc.id, field + ' must be a valid id or null.');
      if (typeof changes.jobId === 'string') {
        const { data, error } = await supabaseAdmin.from('jobs').select('id').eq('id', changes.jobId).eq('user_id', auth.userId).maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'jobId does not belong to this Dokkit workspace.');
      }
      if (typeof changes.existingTaskId === 'string') {
        const { data, error } = await supabaseAdmin.from('tasks').select('id').eq('id', changes.existingTaskId).eq('user_id', auth.userId).neq('status', 'done').maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'existingTaskId is not an open task in this Dokkit workspace.');
      }
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer editable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      let found = false;
      const proposals = (batch.proposals as CaptureProposalItem[]).map((proposal) => {
        if (proposal.proposalId !== args.proposalId) return proposal;
        found = true;
        if (proposal.status === 'created' || proposal.status === 'excluded') return proposal;
        const revised = { ...proposal, ...changes, status: 'pending' as const, error: null } as CaptureProposalItem;
        if (typeof changes.existingTaskId === 'string') revised.operation = 'update';
        return revised;
      });
      if (!found) return toolError(rpc.id, 'proposalId does not belong to this batch.');
      if (proposals.find((p) => p.proposalId === args.proposalId)?.status !== 'pending') return toolError(rpc.id, 'Created or dismissed proposals cannot be revised.');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'needs_review', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being revised. Refresh the Inbox.');
      return toolResult(rpc.id, { revised: true, batchId: saved.id, proposalId: args.proposalId, status: 'needs_review', changes });
    }
    if (name === 'dokkit_dismiss_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds']) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          !Array.isArray(args.proposalIds) || !args.proposalIds.length || args.proposalIds.length > 50 ||
          args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim())) return toolError(rpc.id, 'Provide a batchId and 1–50 proposalIds.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer dismissible.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Set((batch.proposals as CaptureProposalItem[]).map((p) => p.proposalId));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) =>
        ids.has(p.proposalId) && p.status !== 'created' ? { ...p, selected: false, status: 'excluded' as const } : p);
      const remaining = proposals.some((p) => p.status !== 'created' && p.status !== 'excluded');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: remaining ? 'needs_review' : 'cancelled', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being dismissed. Refresh the Inbox.');
      return toolResult(rpc.id, { dismissed: [...ids], batchStatus: remaining ? 'needs_review' : 'cancelled' });
    }
    if (name === 'dokkit_approve_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds','confirmed']) || typeof args.batchId !== 'string' ||
          !/^[0-9a-f-]{36}$/i.test(args.batchId) || !Array.isArray(args.proposalIds) || !args.proposalIds.length ||
          args.proposalIds.length > 50 || args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) ||
          args.confirmed !== true) return toolError(rpc.id, 'Approval requires batchId, 1–50 proposalIds and confirmed:true after an explicit user instruction.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,expires_at,proposals').eq('id', args.batchId).eq('user_id', auth.userId)
        .in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer approvable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Map((batch.proposals as CaptureProposalItem[]).map((p) => [p.proposalId, p]));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const blocked = [...ids].some((id) => known.get(id)?.blocked || known.get(id)?.status === 'excluded' || known.get(id)?.status === 'created');
      if (blocked) return toolError(rpc.id, 'Blocked, dismissed or already-created proposals cannot be approved. Revise or select eligible proposals.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) => p.status === 'created' || p.status === 'excluded'
        ? { ...p, selected: false } : { ...p, selected: ids.has(p.proposalId) });
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'approved', approved_at: new Date().toISOString() })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed before approval. Refresh the Inbox and try again.');
      const authorization = request.headers.get('authorization') || '';
      const headers = new Headers({ authorization, 'content-type': 'application/json' });
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(saved.id) + '/commit', request.url), {
        method: 'POST', headers, body: JSON.stringify({ confirmed: true }),
      }), { params: { proposalId: saved.id } });
      const result = await response.json();
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: true, batchId: saved.id, ...result }, content: [{ type: 'text', text: JSON.stringify({ approved: true, batchId: saved.id, ...result }) }] });
    }
    if (name === 'dokkit_list_tasks') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { tasks: data ?? [] });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,scheduled_date,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const start = new Date(args.startDate + 'T00:00:00.000Z').toISOString();
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', nextDay.toISOString()).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      return toolResult(rpc.id, { meetings: (data ?? []).map((meeting) => ({ ...meeting, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) })) });
    }
    if (name === 'dokkit_list_travel') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const { data: trips, error: tripError } = await supabaseAdmin.from('trips').select('id,name,start_date,end_date').eq('user_id', auth.userId).lte('start_date', args.endDate).gte('end_date', args.startDate).order('start_date', { ascending: true }).limit(100);
      if (tripError) throw tripError;
      const tripIds = (trips ?? []).map((trip) => trip.id);
      const { data: days, error: dayError } = tripIds.length ? await supabaseAdmin.from('trip_days').select('id,trip_id,date,day_start,day_end,arrival_time,departure_time').in('trip_id', tripIds).gte('date', args.startDate).lte('date', args.endDate).order('date', { ascending: true }) : { data: [], error: null };
      if (dayError) throw dayError;
      const dayIds = (days ?? []).map((day) => day.id);
      const { data: stops, error: stopError } = dayIds.length ? await supabaseAdmin.from('activities').select('id,trip_day_id,text,presence,status,order_index,location_text,job_id,drive_mins_to_next').eq('user_id', auth.userId).in('trip_day_id', dayIds).order('order_index', { ascending: true }) : { data: [], error: null };
      if (stopError) throw stopError;
      return toolResult(rpc.id, { trips: (trips ?? []).map((trip) => ({ ...trip, days: (days ?? []).filter((day) => day.trip_id === trip.id).map((day) => ({ ...day, stops: (stops ?? []).filter((stop) => stop.trip_day_id === day.id) })) })) });
    }
    const authorization = request.headers.get('authorization') || '';
    const headers = new Headers({ authorization, 'content-type': 'application/json' });
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone']) || !validDate(args.date) || typeof args.timeZone !== 'string') return toolError(rpc.id, 'A valid date and timeZone are required.');
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','confirmed'];
      if (!hasOnlyKeys(args, allowed) || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','jobId','locationText','lat','lng','notes','participants','confirmed'];
      if (!hasOnlyKeys(args, allowed) || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && (typeof args.startTime !== 'string' || Number.isNaN(Date.parse(args.startTime)))) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ text: args.text, durationMins: args.durationMins, startTime: args.startTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
    } else if (name === 'dokkit_create_trip') {
      const allowed = ['requestId','name','startDate','endDate','intent','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || (args.intent !== undefined && args.intent !== 'work' && args.intent !== 'personal') || args.confirmed !== true) return toolError(rpc.id, 'A valid requestId, trip name, date range and confirmed:true are required.');
      response = await createTrip(new NextRequest(new URL('/app/api/trips', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, startDate: args.startDate, endDate: args.endDate, intent: args.intent }) }));
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch (error) {
    console.error('[mcp] tool execution failed', error instanceof Error ? error.message : 'unknown error');
    return toolError(rpc.id, 'Dokkit tool execution failed.');
  }
} }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks with scheduling, estimate, job and status fields. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 } }, additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}
function challenge() {
  return new Headers({ 'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"', 'Cache-Control': 'no-store' });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function jsonRpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id, result });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.4.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools.filter((tool) => auth.scopes.includes(tool.requiredScope)).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');
  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) return toolError(rpc.id, 'This connection is not authorised for ' + tool.requiredScope + '.');
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
    if (name === 'dokkit_list_inbox') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      const { data, error, count } = await supabaseAdmin.from('integration_proposals')
        .select('id,source,raw_text,proposals,status,created_at,expires_at,approved_at', { count: 'exact' })
        .eq('user_id', auth.userId)
        .in('status', ['needs_review', 'approved'])
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      const batches = data ?? [];
      const batchIds = batches.map((batch) => batch.id);
      const { data: emailMessages, error: emailError } = batchIds.length
        ? await supabaseAdmin.from('inbound_messages')
            .select('id,proposal_batch_id,from_address,subject,received_at,status')
            .eq('user_id', auth.userId).in('proposal_batch_id', batchIds)
        : { data: [], error: null };
      if (emailError) throw emailError;
      return toolResult(rpc.id, {
        inboxCount: count ?? batches.length,
        returnedCount: batches.length,
        truncated: (count ?? batches.length) > batches.length,
        batches,
        emailMessages: emailMessages ?? [],
      });
    }
    if (name === 'dokkit_revise_inbox_proposal') {
      if (!hasOnlyKeys(args, ['batchId', 'proposalId', 'changes']) ||
          typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          typeof args.proposalId !== 'string' || !args.proposalId.trim() ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes)) {
        return toolError(rpc.id, 'Provide batchId, proposalId and a valid changes object.');
      }
      const changes = args.changes as Record<string, unknown>;
      const allowed = ['summary','surfaceDate','dueDate','intendedTime','estimateMins','jobId','locationText','existingTaskId'];
      if (!hasOnlyKeys(changes, allowed) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain only supported proposal fields.');
      if ('summary' in changes && (typeof changes.summary !== 'string' || !changes.summary.trim() || changes.summary.length > 500)) return toolError(rpc.id, 'summary must contain 1–500 characters.');
      for (const field of ['surfaceDate','dueDate'] as const) if (field in changes && changes[field] !== null && !validDate(changes[field])) return toolError(rpc.id, field + ' must be a valid YYYY-MM-DD date or null.');
      if ('intendedTime' in changes && changes.intendedTime !== null && (typeof changes.intendedTime !== 'string' || !/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(changes.intendedTime))) return toolError(rpc.id, 'intendedTime must be HH:mm or null.');
      if ('estimateMins' in changes && changes.estimateMins !== null && (!Number.isInteger(changes.estimateMins) || (changes.estimateMins as number) < 0 || (changes.estimateMins as number) > 1440)) return toolError(rpc.id, 'estimateMins must be 0–1440 or null.');
      if ('locationText' in changes && changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) return toolError(rpc.id, 'locationText must be at most 500 characters or null.');
      for (const field of ['jobId','existingTaskId'] as const) if (field in changes && changes[field] !== null && (typeof changes[field] !== 'string' || !(changes[field] as string).trim())) return toolError(rpc.id, field + ' must be a valid id or null.');
      if (typeof changes.jobId === 'string') {
        const { data, error } = await supabaseAdmin.from('jobs').select('id').eq('id', changes.jobId).eq('user_id', auth.userId).maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'jobId does not belong to this Dokkit workspace.');
      }
      if (typeof changes.existingTaskId === 'string') {
        const { data, error } = await supabaseAdmin.from('tasks').select('id').eq('id', changes.existingTaskId).eq('user_id', auth.userId).neq('status', 'done').maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'existingTaskId is not an open task in this Dokkit workspace.');
      }
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer editable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      let found = false;
      const proposals = (batch.proposals as CaptureProposalItem[]).map((proposal) => {
        if (proposal.proposalId !== args.proposalId) return proposal;
        found = true;
        if (proposal.status === 'created' || proposal.status === 'excluded') return proposal;
        const revised = { ...proposal, ...changes, status: 'pending' as const, error: null } as CaptureProposalItem;
        if (typeof changes.existingTaskId === 'string') revised.operation = 'update';
        return revised;
      });
      if (!found) return toolError(rpc.id, 'proposalId does not belong to this batch.');
      if (proposals.find((p) => p.proposalId === args.proposalId)?.status !== 'pending') return toolError(rpc.id, 'Created or dismissed proposals cannot be revised.');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'needs_review', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being revised. Refresh the Inbox.');
      return toolResult(rpc.id, { revised: true, batchId: saved.id, proposalId: args.proposalId, status: 'needs_review', changes });
    }
    if (name === 'dokkit_dismiss_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds']) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          !Array.isArray(args.proposalIds) || !args.proposalIds.length || args.proposalIds.length > 50 ||
          args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim())) return toolError(rpc.id, 'Provide a batchId and 1–50 proposalIds.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer dismissible.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Set((batch.proposals as CaptureProposalItem[]).map((p) => p.proposalId));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) =>
        ids.has(p.proposalId) && p.status !== 'created' ? { ...p, selected: false, status: 'excluded' as const } : p);
      const remaining = proposals.some((p) => p.status !== 'created' && p.status !== 'excluded');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: remaining ? 'needs_review' : 'cancelled', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being dismissed. Refresh the Inbox.');
      return toolResult(rpc.id, { dismissed: [...ids], batchStatus: remaining ? 'needs_review' : 'cancelled' });
    }
    if (name === 'dokkit_approve_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds','confirmed']) || typeof args.batchId !== 'string' ||
          !/^[0-9a-f-]{36}$/i.test(args.batchId) || !Array.isArray(args.proposalIds) || !args.proposalIds.length ||
          args.proposalIds.length > 50 || args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) ||
          args.confirmed !== true) return toolError(rpc.id, 'Approval requires batchId, 1–50 proposalIds and confirmed:true after an explicit user instruction.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,expires_at,proposals').eq('id', args.batchId).eq('user_id', auth.userId)
        .in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer approvable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Map((batch.proposals as CaptureProposalItem[]).map((p) => [p.proposalId, p]));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const blocked = [...ids].some((id) => known.get(id)?.blocked || known.get(id)?.status === 'excluded' || known.get(id)?.status === 'created');
      if (blocked) return toolError(rpc.id, 'Blocked, dismissed or already-created proposals cannot be approved. Revise or select eligible proposals.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) => p.status === 'created' || p.status === 'excluded'
        ? { ...p, selected: false } : { ...p, selected: ids.has(p.proposalId) });
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'approved', approved_at: new Date().toISOString() })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed before approval. Refresh the Inbox and try again.');
      const authorization = request.headers.get('authorization') || '';
      const headers = new Headers({ authorization, 'content-type': 'application/json' });
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(saved.id) + '/commit', request.url), {
        method: 'POST', headers, body: JSON.stringify({ confirmed: true }),
      }), { params: { proposalId: saved.id } });
      const result = await response.json();
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: true, batchId: saved.id, ...result }, content: [{ type: 'text', text: JSON.stringify({ approved: true, batchId: saved.id, ...result }) }] });
    }
    if (name === 'dokkit_list_tasks') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { tasks: data ?? [] });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,scheduled_date,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const start = new Date(args.startDate + 'T00:00:00.000Z').toISOString();
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', nextDay.toISOString()).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      return toolResult(rpc.id, { meetings: (data ?? []).map((meeting) => ({ ...meeting, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) })) });
    }
    if (name === 'dokkit_list_travel') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const { data: trips, error: tripError } = await supabaseAdmin.from('trips').select('id,name,start_date,end_date').eq('user_id', auth.userId).lte('start_date', args.endDate).gte('end_date', args.startDate).order('start_date', { ascending: true }).limit(100);
      if (tripError) throw tripError;
      const tripIds = (trips ?? []).map((trip) => trip.id);
      const { data: days, error: dayError } = tripIds.length ? await supabaseAdmin.from('trip_days').select('id,trip_id,date,day_start,day_end,arrival_time,departure_time').in('trip_id', tripIds).gte('date', args.startDate).lte('date', args.endDate).order('date', { ascending: true }) : { data: [], error: null };
      if (dayError) throw dayError;
      const dayIds = (days ?? []).map((day) => day.id);
      const { data: stops, error: stopError } = dayIds.length ? await supabaseAdmin.from('activities').select('id,trip_day_id,text,presence,status,order_index,location_text,job_id,drive_mins_to_next').eq('user_id', auth.userId).in('trip_day_id', dayIds).order('order_index', { ascending: true }) : { data: [], error: null };
      if (stopError) throw stopError;
      return toolResult(rpc.id, { trips: (trips ?? []).map((trip) => ({ ...trip, days: (days ?? []).filter((day) => day.trip_id === trip.id).map((day) => ({ ...day, stops: (stops ?? []).filter((stop) => stop.trip_day_id === day.id) })) })) });
    }
    const authorization = request.headers.get('authorization') || '';
    const headers = new Headers({ authorization, 'content-type': 'application/json' });
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone']) || !validDate(args.date) || typeof args.timeZone !== 'string') return toolError(rpc.id, 'A valid date and timeZone are required.');
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','confirmed'];
      if (!hasOnlyKeys(args, allowed) || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','jobId','locationText','lat','lng','notes','participants','confirmed'];
      if (!hasOnlyKeys(args, allowed) || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && (typeof args.startTime !== 'string' || Number.isNaN(Date.parse(args.startTime)))) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ text: args.text, durationMins: args.durationMins, startTime: args.startTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
    } else if (name === 'dokkit_create_trip') {
      const allowed = ['requestId','name','startDate','endDate','intent','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || (args.intent !== undefined && args.intent !== 'work' && args.intent !== 'personal') || args.confirmed !== true) return toolError(rpc.id, 'A valid requestId, trip name, date range and confirmed:true are required.');
      response = await createTrip(new NextRequest(new URL('/app/api/trips', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, startDate: args.startDate, endDate: args.endDate, intent: args.intent }) }));
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch (error) {
    console.error('[mcp] tool execution failed', error instanceof Error ? error.message : 'unknown error');
    return toolError(rpc.id, 'Dokkit tool execution failed.');
  }
} }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Record a meeting the user has explicitly asked you to create, using Dokkit’s existing meeting API and entitlement checks. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks with scheduling, estimate, job and status fields. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 } }, additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}
function challenge() {
  return new Headers({ 'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"', 'Cache-Control': 'no-store' });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function jsonRpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id, result });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.4.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools.filter((tool) => auth.scopes.includes(tool.requiredScope)).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');
  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) return toolError(rpc.id, 'This connection is not authorised for ' + tool.requiredScope + '.');
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
    if (name === 'dokkit_list_inbox') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      const { data, error, count } = await supabaseAdmin.from('integration_proposals')
        .select('id,source,raw_text,proposals,status,created_at,expires_at,approved_at', { count: 'exact' })
        .eq('user_id', auth.userId)
        .in('status', ['needs_review', 'approved'])
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      const batches = data ?? [];
      const batchIds = batches.map((batch) => batch.id);
      const { data: emailMessages, error: emailError } = batchIds.length
        ? await supabaseAdmin.from('inbound_messages')
            .select('id,proposal_batch_id,from_address,subject,received_at,status')
            .eq('user_id', auth.userId).in('proposal_batch_id', batchIds)
        : { data: [], error: null };
      if (emailError) throw emailError;
      return toolResult(rpc.id, {
        inboxCount: count ?? batches.length,
        returnedCount: batches.length,
        truncated: (count ?? batches.length) > batches.length,
        batches,
        emailMessages: emailMessages ?? [],
      });
    }
    if (name === 'dokkit_revise_inbox_proposal') {
      if (!hasOnlyKeys(args, ['batchId', 'proposalId', 'changes']) ||
          typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          typeof args.proposalId !== 'string' || !args.proposalId.trim() ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes)) {
        return toolError(rpc.id, 'Provide batchId, proposalId and a valid changes object.');
      }
      const changes = args.changes as Record<string, unknown>;
      const allowed = ['summary','surfaceDate','dueDate','intendedTime','estimateMins','jobId','locationText','existingTaskId'];
      if (!hasOnlyKeys(changes, allowed) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain only supported proposal fields.');
      if ('summary' in changes && (typeof changes.summary !== 'string' || !changes.summary.trim() || changes.summary.length > 500)) return toolError(rpc.id, 'summary must contain 1–500 characters.');
      for (const field of ['surfaceDate','dueDate'] as const) if (field in changes && changes[field] !== null && !validDate(changes[field])) return toolError(rpc.id, field + ' must be a valid YYYY-MM-DD date or null.');
      if ('intendedTime' in changes && changes.intendedTime !== null && (typeof changes.intendedTime !== 'string' || !/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(changes.intendedTime))) return toolError(rpc.id, 'intendedTime must be HH:mm or null.');
      if ('estimateMins' in changes && changes.estimateMins !== null && (!Number.isInteger(changes.estimateMins) || (changes.estimateMins as number) < 0 || (changes.estimateMins as number) > 1440)) return toolError(rpc.id, 'estimateMins must be 0–1440 or null.');
      if ('locationText' in changes && changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) return toolError(rpc.id, 'locationText must be at most 500 characters or null.');
      for (const field of ['jobId','existingTaskId'] as const) if (field in changes && changes[field] !== null && (typeof changes[field] !== 'string' || !(changes[field] as string).trim())) return toolError(rpc.id, field + ' must be a valid id or null.');
      if (typeof changes.jobId === 'string') {
        const { data, error } = await supabaseAdmin.from('jobs').select('id').eq('id', changes.jobId).eq('user_id', auth.userId).maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'jobId does not belong to this Dokkit workspace.');
      }
      if (typeof changes.existingTaskId === 'string') {
        const { data, error } = await supabaseAdmin.from('tasks').select('id').eq('id', changes.existingTaskId).eq('user_id', auth.userId).neq('status', 'done').maybeSingle();
        if (error) throw error;
        if (!data) return toolError(rpc.id, 'existingTaskId is not an open task in this Dokkit workspace.');
      }
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer editable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      let found = false;
      const proposals = (batch.proposals as CaptureProposalItem[]).map((proposal) => {
        if (proposal.proposalId !== args.proposalId) return proposal;
        found = true;
        if (proposal.status === 'created' || proposal.status === 'excluded') return proposal;
        const revised = { ...proposal, ...changes, status: 'pending' as const, error: null } as CaptureProposalItem;
        if (typeof changes.existingTaskId === 'string') revised.operation = 'update';
        return revised;
      });
      if (!found) return toolError(rpc.id, 'proposalId does not belong to this batch.');
      if (proposals.find((p) => p.proposalId === args.proposalId)?.status !== 'pending') return toolError(rpc.id, 'Created or dismissed proposals cannot be revised.');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'needs_review', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being revised. Refresh the Inbox.');
      return toolResult(rpc.id, { revised: true, batchId: saved.id, proposalId: args.proposalId, status: 'needs_review', changes });
    }
    if (name === 'dokkit_dismiss_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds']) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) ||
          !Array.isArray(args.proposalIds) || !args.proposalIds.length || args.proposalIds.length > 50 ||
          args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim())) return toolError(rpc.id, 'Provide a batchId and 1–50 proposalIds.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals').select('id,status,expires_at,proposals')
        .eq('id', args.batchId).eq('user_id', auth.userId).in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer dismissible.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Set((batch.proposals as CaptureProposalItem[]).map((p) => p.proposalId));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) =>
        ids.has(p.proposalId) && p.status !== 'created' ? { ...p, selected: false, status: 'excluded' as const } : p);
      const remaining = proposals.some((p) => p.status !== 'created' && p.status !== 'excluded');
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: remaining ? 'needs_review' : 'cancelled', approved_at: null })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed while it was being dismissed. Refresh the Inbox.');
      return toolResult(rpc.id, { dismissed: [...ids], batchStatus: remaining ? 'needs_review' : 'cancelled' });
    }
    if (name === 'dokkit_approve_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','proposalIds','confirmed']) || typeof args.batchId !== 'string' ||
          !/^[0-9a-f-]{36}$/i.test(args.batchId) || !Array.isArray(args.proposalIds) || !args.proposalIds.length ||
          args.proposalIds.length > 50 || args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) ||
          args.confirmed !== true) return toolError(rpc.id, 'Approval requires batchId, 1–50 proposalIds and confirmed:true after an explicit user instruction.');
      const { data: batch, error } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,expires_at,proposals').eq('id', args.batchId).eq('user_id', auth.userId)
        .in('status', ['needs_review','approved']).maybeSingle();
      if (error) throw error;
      if (!batch) return toolError(rpc.id, 'Incoming batch not found or no longer approvable.');
      if (new Date(batch.expires_at).getTime() <= Date.now()) return toolError(rpc.id, 'This Incoming batch has expired.');
      if (!Array.isArray(batch.proposals)) return toolError(rpc.id, 'Stored proposal data is invalid.');
      const ids = new Set(args.proposalIds as string[]);
      const known = new Map((batch.proposals as CaptureProposalItem[]).map((p) => [p.proposalId, p]));
      if ([...ids].some((id) => !known.has(id))) return toolError(rpc.id, 'A proposalId does not belong to this batch.');
      const blocked = [...ids].some((id) => known.get(id)?.blocked || known.get(id)?.status === 'excluded' || known.get(id)?.status === 'created');
      if (blocked) return toolError(rpc.id, 'Blocked, dismissed or already-created proposals cannot be approved. Revise or select eligible proposals.');
      const proposals = (batch.proposals as CaptureProposalItem[]).map((p) => p.status === 'created' || p.status === 'excluded'
        ? { ...p, selected: false } : { ...p, selected: ids.has(p.proposalId) });
      const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
        .update({ proposals, status: 'approved', approved_at: new Date().toISOString() })
        .eq('id', args.batchId).eq('user_id', auth.userId).eq('status', batch.status).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return toolError(rpc.id, 'The batch changed before approval. Refresh the Inbox and try again.');
      const authorization = request.headers.get('authorization') || '';
      const headers = new Headers({ authorization, 'content-type': 'application/json' });
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(saved.id) + '/commit', request.url), {
        method: 'POST', headers, body: JSON.stringify({ confirmed: true }),
      }), { params: { proposalId: saved.id } });
      const result = await response.json();
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: true, batchId: saved.id, ...result }, content: [{ type: 'text', text: JSON.stringify({ approved: true, batchId: saved.id, ...result }) }] });
    }
    if (name === 'dokkit_list_tasks') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { tasks: data ?? [] });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,scheduled_date,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const start = new Date(args.startDate + 'T00:00:00.000Z').toISOString();
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', nextDay.toISOString()).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      return toolResult(rpc.id, { meetings: (data ?? []).map((meeting) => ({ ...meeting, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) })) });
    }
    if (name === 'dokkit_list_travel') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const { data: trips, error: tripError } = await supabaseAdmin.from('trips').select('id,name,start_date,end_date').eq('user_id', auth.userId).lte('start_date', args.endDate).gte('end_date', args.startDate).order('start_date', { ascending: true }).limit(100);
      if (tripError) throw tripError;
      const tripIds = (trips ?? []).map((trip) => trip.id);
      const { data: days, error: dayError } = tripIds.length ? await supabaseAdmin.from('trip_days').select('id,trip_id,date,day_start,day_end,arrival_time,departure_time').in('trip_id', tripIds).gte('date', args.startDate).lte('date', args.endDate).order('date', { ascending: true }) : { data: [], error: null };
      if (dayError) throw dayError;
      const dayIds = (days ?? []).map((day) => day.id);
      const { data: stops, error: stopError } = dayIds.length ? await supabaseAdmin.from('activities').select('id,trip_day_id,text,presence,status,order_index,location_text,job_id,drive_mins_to_next').eq('user_id', auth.userId).in('trip_day_id', dayIds).order('order_index', { ascending: true }) : { data: [], error: null };
      if (stopError) throw stopError;
      return toolResult(rpc.id, { trips: (trips ?? []).map((trip) => ({ ...trip, days: (days ?? []).filter((day) => day.trip_id === trip.id).map((day) => ({ ...day, stops: (stops ?? []).filter((stop) => stop.trip_day_id === day.id) })) })) });
    }
    const authorization = request.headers.get('authorization') || '';
    const headers = new Headers({ authorization, 'content-type': 'application/json' });
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone']) || !validDate(args.date) || typeof args.timeZone !== 'string') return toolError(rpc.id, 'A valid date and timeZone are required.');
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','confirmed'];
      if (!hasOnlyKeys(args, allowed) || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','jobId','locationText','lat','lng','notes','participants','confirmed'];
      if (!hasOnlyKeys(args, allowed) || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && (typeof args.startTime !== 'string' || Number.isNaN(Date.parse(args.startTime)))) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ text: args.text, durationMins: args.durationMins, startTime: args.startTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
    } else if (name === 'dokkit_create_trip') {
      const allowed = ['requestId','name','startDate','endDate','intent','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || (args.intent !== undefined && args.intent !== 'work' && args.intent !== 'personal') || args.confirmed !== true) return toolError(rpc.id, 'A valid requestId, trip name, date range and confirmed:true are required.');
      response = await createTrip(new NextRequest(new URL('/app/api/trips', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, startDate: args.startDate, endDate: args.endDate, intent: args.intent }) }));
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch (error) {
    console.error('[mcp] tool execution failed', error instanceof Error ? error.message : 'unknown error');
    return toolError(rpc.id, 'Dokkit tool execution failed.');
  }
}