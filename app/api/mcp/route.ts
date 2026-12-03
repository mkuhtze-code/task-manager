import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { GET as readDay } from '@/app/api/claude/v1/day/route';
import { POST as stageProposals } from '@/app/api/claude/v1/proposals/route';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';
import { POST as createJob } from '@/app/api/jobs/route';
import { POST as createMeeting } from '@/app/api/meetings/route';
import { POST as createTrip } from '@/app/api/trips/route';
import { POST as reviseTask } from '@/app/api/claude/v1/tasks/[taskId]/revise/route';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export const runtime = 'nodejs';
const RESOURCE_METADATA_URL = 'https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp';
type McpScope = 'today:read' | 'tasks:read' | 'tasks:manage' | 'jobs:read' | 'jobs:manage' | 'meetings:read' | 'meetings:manage' | 'travel:read' | 'travel:manage' | 'inbox:read' | 'inbox:manage';
type McpTool = { name: string; requiredScope: McpScope; description: string; inputSchema: Record<string, unknown> };

// Explicit allow-list. Administrative, account, security and preference APIs are never proxied.
const tools: McpTool[] = [
  { name: 'dokkit_read_day', requiredScope: 'today:read', description: 'Read Today, open work, meetings/calendar commitments, travel presence and supported capacity.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location and scheduled date.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_create_job', requiredScope: 'jobs:manage', description: 'Create a job the user has explicitly asked you to create, using Dokkit’s existing job API and entitlement checks. This is a real write. Require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Record a meeting the user has explicitly asked you to create, using Dokkit’s existing meeting API and entitlement checks. For timed meetings, supply startTime as a workspace-local YYYY-MM-DDTHH:mm wall clock (no UTC offset) and timeZone as an IANA zone; Dokkit converts it to UTC. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DDTHH:mm wall clock, without a UTC offset.' }, timeZone: { type: 'string', description: 'IANA time zone, for example Pacific/Auckland.' }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks. intended_time is the effective time for the requested workspace-local day; storedIntendedTime preserves the original stored value, and carried tasks have no effective time. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 }, date: { type: 'string' }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_revise_task', requiredScope: 'tasks:manage', description: 'Revise one open task through Dokkit Capture’s shared commit writer after explicit user confirmation. Requires taskId, stable UUID requestId, current updatedAt and allow-listed changes. Supports title, estimate, dates, intended time, action/event role, location, Job and trigger condition. Cannot change status, start/stop work or delete tasks.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, estimateMins: { type: 'integer', minimum: 0, maximum: 1440 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, locationText: { type: ['string','null'], maxLength: 500 }, jobId: { type: ['string','null'] }, triggerCondition: { type: ['string','null'], maxLength: 500 } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12},
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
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
/** Convert a workspace-local wall clock to an absolute instant without guessing the server timezone. */
function zonedLocalDateTimeToUtc(value: unknown, timeZone: unknown): string | null {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText ?? '0');
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const targetDate = new Date(target);
  if (targetDate.getUTCFullYear() !== year || targetDate.getUTCMonth() !== month - 1 ||
      targetDate.getUTCDate() !== day || targetDate.getUTCHours() !== hour ||
      targetDate.getUTCMinutes() !== minute || targetDate.getUTCSeconds() !== second) return null;
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    const partsAt = (instant: number) => Object.fromEntries(
      formatter.formatToParts(new Date(instant)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(guess);
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    const resolved = partsAt(guess);
    if (Number(resolved.year) !== year || Number(resolved.month) !== month || Number(resolved.day) !== day ||
        Number(resolved.hour) !== hour || Number(resolved.minute) !== minute || Number(resolved.second) !== second) return null;
    return new Date(guess).toISOString();
  } catch { return null; }
}

function localDateForZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.year) + '-' + String(fields.month) + '-' + String(fields.day);
}
function localClockForInstant(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.hour) + ':' + String(fields.minute);
}
function titleClockMinutes(value: string): number | null {
  const match = value.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = /^p/i.test(match[3]);
  hour = hour % 12 + (pm ? 12 : 0);
  return hour * 60 + minute;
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
    if (name === 'dokkit_list_subtasks') {
      if (!hasOnlyKeys(args, ['taskId']) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId)) return toolError(rpc.id, 'A valid taskId is required.');
      const { data: task, error: taskError } = await supabaseAdmin.from('tasks').select('id').eq('id', args.taskId).eq('user_id', auth.userId).maybeSingle();
      if (taskError) throw taskError;
      if (!task) return toolError(rpc.id, 'Parent task not found in this workspace.');
      const { data, error } = await supabaseAdmin.from('subtasks').select('id,task_id,text,mins,done,order_index,created_at').eq('user_id', auth.userId).eq('task_id', args.taskId).order('order_index', { ascending: true });
      if (error) throw error;
      return toolResult(rpc.id, { taskId: args.taskId, subtasks: data ?? [] });
    }
    if (name === 'dokkit_create_subtask') {
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, ['taskId','requestId','text','mins','confirmed']) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || (args.mins !== undefined && (!Number.isInteger(args.mins) || args.mins < 0 || args.mins > 1440)) || args.confirmed !== true) return toolError(rpc.id, 'Subtask creation requires a valid taskId, UUID requestId, text and confirmed:true.');
      const { data: task, error: taskError } = await supabaseAdmin.from('tasks').select('id,status').eq('id', args.taskId).eq('user_id', auth.userId).maybeSingle();
      if (taskError) throw taskError;
      if (!task || ['done','completed','closed'].includes(task.status)) return toolError(rpc.id, 'Parent task must exist and remain open in this workspace.');
      const { data: existing, error: existingError } = await supabaseAdmin.from('subtasks').select('id,task_id,text,mins,done,order_index').eq('id', args.requestId).eq('user_id', auth.userId).maybeSingle();
      if (existingError) throw existingError;
      if (existing) {
        if (existing.task_id !== args.taskId || existing.text !== args.text.trim() || existing.mins !== (args.mins ?? 0)) return toolError(rpc.id, 'This requestId was already used for different subtask details.');
        return toolResult(rpc.id, { subtask: existing, alreadyExisted: true });
      }
      const { data: last, error: orderError } = await supabaseAdmin.from('subtasks').select('order_index').eq('user_id', auth.userId).eq('task_id', args.taskId).order('order_index', { ascending: false }).limit(1).maybeSingle();
      if (orderError) throw orderError;
      const { data: created, error: createError } = await supabaseAdmin.from('subtasks').insert({ id: args.requestId, user_id: auth.userId, task_id: args.taskId, text: args.text.trim(), mins: args.mins ?? 0, done: false, order_index: (last?.order_index ?? -1) + 1 }).select('id,task_id,text,mins,done,order_index,created_at').single();
      if (createError) throw createError;
      const { data: verified, error: verifyError } = await supabaseAdmin.from('subtasks').select('id,task_id,text,mins,done,order_index').eq('id', created.id).eq('user_id', auth.userId).single();
      if (verifyError || !verified) throw verifyError ?? new Error('Subtask write could not be verified.');
      return toolResult(rpc.id, { subtask: verified, alreadyExisted: false });
    }
    if (name === 'dokkit_revise_subtask') {
      if (!hasOnlyKeys(args, ['taskId','subtaskId','changes','confirmed']) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) || typeof args.subtaskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.subtaskId) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || !hasOnlyKeys(args.changes, ['text','mins','done']) || Object.keys(args.changes).length === 0 || args.confirmed !== true) return toolError(rpc.id, 'Provide taskId, subtaskId, supported changes and confirmed:true.');
      const changes = args.changes as Record<string, unknown>;
      if ('text' in changes && (typeof changes.text !== 'string' || !changes.text.trim() || changes.text.length > 500)) return toolError(rpc.id, 'Subtask text must contain 1–500 characters.');
      if ('mins' in changes && (!Number.isInteger(changes.mins) || (changes.mins as number) < 0 || (changes.mins as number) > 1440)) return toolError(rpc.id, 'Subtask mins must be an integer from 0 to 1440.');
      if ('done' in changes && typeof changes.done !== 'boolean') return toolError(rpc.id, 'Subtask done must be a boolean.');
      const { data: task, error: taskError } = await supabaseAdmin.from('tasks').select('id').eq('id', args.taskId).eq('user_id', auth.userId).maybeSingle();
      if (taskError) throw taskError;
      if (!task) return toolError(rpc.id, 'Parent task not found in this workspace.');
      const update: Record<string, unknown> = {};
      if ('text' in changes) update.text = (changes.text as string).trim();
      if ('mins' in changes) update.mins = changes.mins;
      if ('done' in changes) update.done = changes.done;
      const { data: saved, error } = await supabaseAdmin.from('subtasks').update(update).eq('id', args.subtaskId).eq('task_id', args.taskId).eq('user_id', auth.userId).select('id,task_id,text,mins,done,order_index').maybeSingle();
      if (error) throw error;
      if (!saved) return toolError(rpc.id, 'Subtask not found under this parent task in this workspace.');
      return toolResult(rpc.id, { subtask: saved, updated: true });
    }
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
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
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
      });
      return toolResult(rpc.id, { dateRange: { startDate: args.startDate, endDate: args.endDate }, timeZone: args.timeZone, meetings });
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
    } else if (name === 'dokkit_create_trip') {
      const allowed = ['requestId','name','startDate','endDate','intent','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || (args.intent !== undefined && args.intent !== 'work' && args.intent !== 'personal') || args.confirmed !== true) return toolError(rpc.id, 'A valid requestId, trip name, date range and confirmed:true are required.');
      response = await createTrip(new NextRequest(new URL('/app/api/trips', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, startDate: args.startDate, endDate: args.endDate, intent: args.intent }) }));
    } else if (name === 'dokkit_create_structured_tasks') {
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, ['rawText','requestId','proposals','confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || !uuid || !Array.isArray(args.proposals) || args.proposals.length < 1 || args.proposals.length > 100 || args.confirmed !== true) return toolError(rpc.id, 'Structured creation requires rawText evidence, a stable UUID requestId, 1–100 proposals and confirmed:true.');
      const batch = { batchId: args.requestId, source: 'agent', rawText: args.rawText, proposals: args.proposals };
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ batch, source: 'agent', requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'No valid structured proposals were produced. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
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
} }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_structured_tasks', requiredScope: 'tasks:manage', description: 'Create tasks from your own structured interpretation without sending natural language through Dokkit Capture. Submit canonical proposals with explicit fields, relationships and dates. Dokkit validates workspace ownership, resolves permitted links, applies domain rules and commits through the shared task writer. Requires a direct user instruction, confirmed:true and a stable UUID requestId. Blocked or invalid proposals are not written.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000, description: 'Original user wording retained for audit/evidence only; it is not reinterpreted.' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12},
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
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
/** Convert a workspace-local wall clock to an absolute instant without guessing the server timezone. */
function zonedLocalDateTimeToUtc(value: unknown, timeZone: unknown): string | null {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText ?? '0');
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const targetDate = new Date(target);
  if (targetDate.getUTCFullYear() !== year || targetDate.getUTCMonth() !== month - 1 ||
      targetDate.getUTCDate() !== day || targetDate.getUTCHours() !== hour ||
      targetDate.getUTCMinutes() !== minute || targetDate.getUTCSeconds() !== second) return null;
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    const partsAt = (instant: number) => Object.fromEntries(
      formatter.formatToParts(new Date(instant)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(guess);
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    const resolved = partsAt(guess);
    if (Number(resolved.year) !== year || Number(resolved.month) !== month || Number(resolved.day) !== day ||
        Number(resolved.hour) !== hour || Number(resolved.minute) !== minute || Number(resolved.second) !== second) return null;
    return new Date(guess).toISOString();
  } catch { return null; }
}

function localDateForZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.year) + '-' + String(fields.month) + '-' + String(fields.day);
}
function localClockForInstant(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.hour) + ':' + String(fields.minute);
}
function titleClockMinutes(value: string): number | null {
  const match = value.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = /^p/i.test(match[3]);
  hour = hour % 12 + (pm ? 12 : 0);
  return hour * 60 + minute;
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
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
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
      });
      return toolResult(rpc.id, { dateRange: { startDate: args.startDate, endDate: args.endDate }, timeZone: args.timeZone, meetings });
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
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
} }, proposals: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', properties: { proposalId: { type: 'string', minLength: 1, maxLength: 128 }, operation: { type: 'string', enum: ['create','update'] }, summary: { type: 'string', minLength: 1, maxLength: 1000 }, sourceText: { type: 'string', maxLength: 5000 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, triggerCondition: { type: ['string','null'], maxLength: 500 }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, existingTaskId: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'], maxLength: 500 }, blocked: { type: 'boolean' }, blockReason: { type: ['string','null'], maxLength: 500 } }, required: ['proposalId','operation','summary'], additionalProperties: false } }, confirmed: { type: 'boolean', const: true } }, required: ['rawText','requestId','proposals','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_subtasks', requiredScope: 'tasks:read', description: 'List genuine child subtasks for one task. The parent task must belong to the authenticated workspace.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'], additionalProperties: false } },
  { name: 'dokkit_create_subtask', requiredScope: 'tasks:manage', description: 'Create a genuine child subtask under an existing open task. requestId is used as the subtask UUID so retries are idempotent. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12},
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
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
/** Convert a workspace-local wall clock to an absolute instant without guessing the server timezone. */
function zonedLocalDateTimeToUtc(value: unknown, timeZone: unknown): string | null {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText ?? '0');
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const targetDate = new Date(target);
  if (targetDate.getUTCFullYear() !== year || targetDate.getUTCMonth() !== month - 1 ||
      targetDate.getUTCDate() !== day || targetDate.getUTCHours() !== hour ||
      targetDate.getUTCMinutes() !== minute || targetDate.getUTCSeconds() !== second) return null;
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    const partsAt = (instant: number) => Object.fromEntries(
      formatter.formatToParts(new Date(instant)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(guess);
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    const resolved = partsAt(guess);
    if (Number(resolved.year) !== year || Number(resolved.month) !== month || Number(resolved.day) !== day ||
        Number(resolved.hour) !== hour || Number(resolved.minute) !== minute || Number(resolved.second) !== second) return null;
    return new Date(guess).toISOString();
  } catch { return null; }
}

function localDateForZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.year) + '-' + String(fields.month) + '-' + String(fields.day);
}
function localClockForInstant(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.hour) + ':' + String(fields.minute);
}
function titleClockMinutes(value: string): number | null {
  const match = value.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = /^p/i.test(match[3]);
  hour = hour % 12 + (pm ? 12 : 0);
  return hour * 60 + minute;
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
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
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
      });
      return toolResult(rpc.id, { dateRange: { startDate: args.startDate, endDate: args.endDate }, timeZone: args.timeZone, meetings });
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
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
} }, text: { type: 'string', minLength: 1, maxLength: 500 }, mins: { type: 'integer', minimum: 0, maximum: 1440 }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','text','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_subtask', requiredScope: 'tasks:manage', description: 'Revise a subtask title, estimate or completion state under an existing task. Requires direct user instruction and confirmed:true. Permanent deletion is not available.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, subtaskId: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, mins: { type: 'integer', minimum: 0, maximum: 1440 }, done: { type: 'boolean' } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','subtaskId','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Changes return the batch to needs_review; this never creates or updates tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false } }, required: ['batchId','proposalId','changes'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } } }, required: ['batchId','proposalIds'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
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
/** Convert a workspace-local wall clock to an absolute instant without guessing the server timezone. */
function zonedLocalDateTimeToUtc(value: unknown, timeZone: unknown): string | null {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText ?? '0');
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const targetDate = new Date(target);
  if (targetDate.getUTCFullYear() !== year || targetDate.getUTCMonth() !== month - 1 ||
      targetDate.getUTCDate() !== day || targetDate.getUTCHours() !== hour ||
      targetDate.getUTCMinutes() !== minute || targetDate.getUTCSeconds() !== second) return null;
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    const partsAt = (instant: number) => Object.fromEntries(
      formatter.formatToParts(new Date(instant)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(guess);
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    const resolved = partsAt(guess);
    if (Number(resolved.year) !== year || Number(resolved.month) !== month || Number(resolved.day) !== day ||
        Number(resolved.hour) !== hour || Number(resolved.minute) !== minute || Number(resolved.second) !== second) return null;
    return new Date(guess).toISOString();
  } catch { return null; }
}

function localDateForZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.year) + '-' + String(fields.month) + '-' + String(fields.day);
}
function localClockForInstant(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.hour) + ':' + String(fields.minute);
}
function titleClockMinutes(value: string): number | null {
  const match = value.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = /^p/i.test(match[3]);
  hour = hour % 12 + (pm ? 12 : 0);
  return hour * 60 + minute;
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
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
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
      });
      return toolResult(rpc.id, { dateRange: { startDate: args.startDate, endDate: args.endDate }, timeZone: args.timeZone, meetings });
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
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