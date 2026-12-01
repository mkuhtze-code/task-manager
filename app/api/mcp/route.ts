import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { GET as readDay } from '@/app/api/claude/v1/day/route';
import { POST as stageProposals } from '@/app/api/claude/v1/proposals/route';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';

export const runtime = 'nodejs';

const RESOURCE_METADATA_URL = 'https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp';

type McpScope = 'day:read' | 'jobs:read' | 'meetings:read' | 'travel:read' | 'proposals:write' | 'proposals:commit';
type McpTool = {
  name: string;
  requiredScope: McpScope;
  description: string;
  inputSchema: Record<string, unknown>;
};

// This is an explicit allow-list, not a proxy to Dokkit's general API.
// Account, profile, preferences, security, billing, entitlements and
// connection-administration routes must never be registered here.
const tools: McpTool[] = [
  { name: 'dokkit_read_day', requiredScope: 'day:read', description: 'Read the authenticated user’s Dokkit day, open work, commitments and supported capacity.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location and scheduled date.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List the authenticated user’s meetings and attendees for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List the authenticated user’s trips, days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_stage_proposals', requiredScope: 'proposals:write', description: 'Stage natural-language work as reviewable Dokkit Capture proposals. This never writes tasks; owner approval in Dokkit Incoming is required.', inputSchema: { type: 'object', properties: { rawText: { type: 'string' }, timeZone: { type: 'string' } }, required: ['rawText'], additionalProperties: false } },
  { name: 'dokkit_commit_approved_proposals', requiredScope: 'proposals:commit', description: 'Commit only proposals already approved by the workspace owner in Dokkit Incoming.', inputSchema: { type: 'object', properties: { proposalId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['proposalId', 'confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['day:read', 'jobs:read', 'meetings:read', 'travel:read', 'proposals:write', 'proposals:commit'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}

function challenge() {
  return new Headers({
    'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"',
    'Cache-Control': 'no-store',
  });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function jsonRpc(id: unknown, result: unknown, status = 200) {
  return NextResponse.json({ jsonrpc: '2.0', id, result }, { status });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });

  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.2.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools
      .filter((tool) => auth.scopes.includes(tool.requiredScope))
      .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');

  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'This connection is not authorised for ' + tool.requiredScope + '.' }] });
  }

  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Arguments must not include credentials, SQL, or user identifiers.' }] });
  const authorization = request.headers.get('authorization') || '';
  const headers = new Headers({ authorization, 'content-type': 'application/json' });

  try {
    let response: Response;
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only limit is accepted.' }] });
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'limit must be an integer from 1 to 100.' }] });
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,scheduled_date,created_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw new Error('Could not read jobs.');
      return jsonRpc(rpc.id, { isError: false, structuredContent: { jobs: data ?? [] }, content: [{ type: 'text', text: JSON.stringify({ jobs: data ?? [] }) }] });
    } else if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || typeof args.startDate !== 'string' || typeof args.endDate !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(args.startDate) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(args.endDate) || args.endDate < args.startDate) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).' }] });
      const start = new Date(args.startDate + 'T00:00:00.000Z').toISOString();
      const endDate = new Date(args.endDate + 'T00:00:00.000Z'); endDate.setUTCDate(endDate.getUTCDate() + 1);
      const end = endDate.toISOString();
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,duration_mins,start_time,source,job_id,location_text,notes').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw new Error('Could not read meetings.');
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw new Error('Could not read meeting attendees.');
      const meetings = (data ?? []).map((meeting) => ({ ...meeting, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) }));
      return jsonRpc(rpc.id, { isError: false, structuredContent: { meetings }, content: [{ type: 'text', text: JSON.stringify({ meetings }) }] });
    } else if (name === 'dokkit_list_travel') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || typeof args.startDate !== 'string' || typeof args.endDate !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(args.startDate) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(args.endDate) || args.endDate < args.startDate) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).' }] });
      const { data: trips, error: tripError } = await supabaseAdmin.from('trips').select('id,name,intent,start_date,end_date').eq('user_id', auth.userId).lte('start_date', args.endDate).gte('end_date', args.startDate).order('start_date', { ascending: true }).limit(100);
      if (tripError) throw new Error('Could not read trips.');
      const tripIds = (trips ?? []).map((trip) => trip.id);
      const { data: days, error: dayError } = tripIds.length ? await supabaseAdmin.from('trip_days').select('id,trip_id,date,day_start,day_end,arrival_time,departure_time').in('trip_id', tripIds).gte('date', args.startDate).lte('date', args.endDate).order('date', { ascending: true }) : { data: [], error: null };
      if (dayError) throw new Error('Could not read trip days.');
      const dayIds = (days ?? []).map((day) => day.id);
      const { data: stops, error: stopError } = dayIds.length ? await supabaseAdmin.from('activities').select('id,trip_day_id,text,presence,status,order_index,location_text,job_id,drive_mins_to_next').eq('user_id', auth.userId).in('trip_day_id', dayIds).order('order_index', { ascending: true }) : { data: [], error: null };
      if (stopError) throw new Error('Could not read travel stops.');
      const result = (trips ?? []).map((trip) => ({ ...trip, days: (days ?? []).filter((day) => day.trip_id === trip.id).map((day) => ({ ...day, stops: (stops ?? []).filter((stop) => stop.trip_day_id === day.id) })) }));
      return jsonRpc(rpc.id, { isError: false, structuredContent: { trips: result }, content: [{ type: 'text', text: JSON.stringify({ trips: result }) }] });
    } else if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only date and timeZone are accepted.' }] });
      if (typeof args.date !== 'string' || typeof args.timeZone !== 'string') return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'date and timeZone are required.' }] });
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date);
      url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_stage_proposals') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only rawText and timeZone are accepted.' }] });
      if (typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'rawText must contain 1–20,000 characters.' }] });
      response = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone }) }));
    } else if (name === 'dokkit_commit_approved_proposals') {
      if (!hasOnlyKeys(args, ['proposalId', 'confirmed'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only proposalId and confirmed are accepted.' }] });
      if (typeof args.proposalId !== 'string' || args.confirmed !== true) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'proposalId and confirmed:true are required.' }] });
      response = await commitProposals(
        new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(args.proposalId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }),
        { params: { proposalId: args.proposalId } },
      );
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Dokkit tool execution failed.' }] });
  }
}
 }, endDate: { type: 'string', pattern: '^\\\\d{4}-\\\\d{2}-\\\\d{2} requiredScope: 'proposals:write', description: 'Stage natural-language work as reviewable Dokkit Capture proposals. This never writes tasks; the user must approve the exact proposals inside Dokkit.', inputSchema: { type: 'object', properties: { rawText: { type: 'string' }, timeZone: { type: 'string' } }, required: ['rawText'], additionalProperties: false } },
  { name: 'dokkit_commit_approved_proposals', requiredScope: 'proposals:commit', description: 'Commit only after the user approved the exact proposal inside Dokkit. Machine confirmation alone cannot bypass owner approval.', inputSchema: { type: 'object', properties: { proposalId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['proposalId', 'confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['day:read', 'jobs:read', 'meetings:read', 'travel:read', 'proposals:write', 'proposals:commit'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}

function challenge() {
  return new Headers({
    'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"',
    'Cache-Control': 'no-store',
  });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function jsonRpc(id: unknown, result: unknown, status = 200) {
  return NextResponse.json({ jsonrpc: '2.0', id, result }, { status });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });

  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.2.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools
      .filter((tool) => auth.scopes.includes(tool.requiredScope))
      .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');

  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'This connection is not authorised for ' + tool.requiredScope + '.' }] });
  }

  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Arguments must not include credentials, SQL, or user identifiers.' }] });
  const authorization = request.headers.get('authorization') || '';
  const headers = new Headers({ authorization, 'content-type': 'application/json' });

  try {
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only date and timeZone are accepted.' }] });
      if (typeof args.date !== 'string' || typeof args.timeZone !== 'string') return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'date and timeZone are required.' }] });
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date);
      url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_stage_proposals') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only rawText and timeZone are accepted.' }] });
      if (typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'rawText must contain 1–20,000 characters.' }] });
      response = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone }) }));
    } else if (name === 'dokkit_commit_approved_proposals') {
      if (!hasOnlyKeys(args, ['proposalId', 'confirmed'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only proposalId and confirmed are accepted.' }] });
      if (typeof args.proposalId !== 'string' || args.confirmed !== true) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'proposalId and confirmed:true are required.' }] });
      response = await commitProposals(
        new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(args.proposalId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }),
        { params: { proposalId: args.proposalId } },
      );
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Dokkit tool execution failed.' }] });
  }
}
 } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List the authenticated user’s trips and their days and stops within a date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\\\d{4}-\\\\d{2}-\\\\d{2} requiredScope: 'proposals:write', description: 'Stage natural-language work as reviewable Dokkit Capture proposals. This never writes tasks; the user must approve the exact proposals inside Dokkit.', inputSchema: { type: 'object', properties: { rawText: { type: 'string' }, timeZone: { type: 'string' } }, required: ['rawText'], additionalProperties: false } },
  { name: 'dokkit_commit_approved_proposals', requiredScope: 'proposals:commit', description: 'Commit only after the user approved the exact proposal inside Dokkit. Machine confirmation alone cannot bypass owner approval.', inputSchema: { type: 'object', properties: { proposalId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['proposalId', 'confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['day:read', 'proposals:write', 'proposals:commit'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}

function challenge() {
  return new Headers({
    'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"',
    'Cache-Control': 'no-store',
  });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function jsonRpc(id: unknown, result: unknown, status = 200) {
  return NextResponse.json({ jsonrpc: '2.0', id, result }, { status });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });

  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.2.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools
      .filter((tool) => auth.scopes.includes(tool.requiredScope))
      .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');

  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'This connection is not authorised for ' + tool.requiredScope + '.' }] });
  }

  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Arguments must not include credentials, SQL, or user identifiers.' }] });
  const authorization = request.headers.get('authorization') || '';
  const headers = new Headers({ authorization, 'content-type': 'application/json' });

  try {
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only date and timeZone are accepted.' }] });
      if (typeof args.date !== 'string' || typeof args.timeZone !== 'string') return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'date and timeZone are required.' }] });
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date);
      url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_stage_proposals') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only rawText and timeZone are accepted.' }] });
      if (typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'rawText must contain 1–20,000 characters.' }] });
      response = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone }) }));
    } else if (name === 'dokkit_commit_approved_proposals') {
      if (!hasOnlyKeys(args, ['proposalId', 'confirmed'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only proposalId and confirmed are accepted.' }] });
      if (typeof args.proposalId !== 'string' || args.confirmed !== true) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'proposalId and confirmed:true are required.' }] });
      response = await commitProposals(
        new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(args.proposalId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }),
        { params: { proposalId: args.proposalId } },
      );
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Dokkit tool execution failed.' }] });
  }
}
 }, endDate: { type: 'string', pattern: '^\\\\d{4}-\\\\d{2}-\\\\d{2} requiredScope: 'proposals:write', description: 'Stage natural-language work as reviewable Dokkit Capture proposals. This never writes tasks; the user must approve the exact proposals inside Dokkit.', inputSchema: { type: 'object', properties: { rawText: { type: 'string' }, timeZone: { type: 'string' } }, required: ['rawText'], additionalProperties: false } },
  { name: 'dokkit_commit_approved_proposals', requiredScope: 'proposals:commit', description: 'Commit only after the user approved the exact proposal inside Dokkit. Machine confirmation alone cannot bypass owner approval.', inputSchema: { type: 'object', properties: { proposalId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['proposalId', 'confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['day:read', 'proposals:write', 'proposals:commit'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}

function challenge() {
  return new Headers({
    'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"',
    'Cache-Control': 'no-store',
  });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function jsonRpc(id: unknown, result: unknown, status = 200) {
  return NextResponse.json({ jsonrpc: '2.0', id, result }, { status });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });

  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.2.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools
      .filter((tool) => auth.scopes.includes(tool.requiredScope))
      .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');

  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'This connection is not authorised for ' + tool.requiredScope + '.' }] });
  }

  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Arguments must not include credentials, SQL, or user identifiers.' }] });
  const authorization = request.headers.get('authorization') || '';
  const headers = new Headers({ authorization, 'content-type': 'application/json' });

  try {
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only date and timeZone are accepted.' }] });
      if (typeof args.date !== 'string' || typeof args.timeZone !== 'string') return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'date and timeZone are required.' }] });
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date);
      url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_stage_proposals') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only rawText and timeZone are accepted.' }] });
      if (typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'rawText must contain 1–20,000 characters.' }] });
      response = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone }) }));
    } else if (name === 'dokkit_commit_approved_proposals') {
      if (!hasOnlyKeys(args, ['proposalId', 'confirmed'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only proposalId and confirmed are accepted.' }] });
      if (typeof args.proposalId !== 'string' || args.confirmed !== true) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'proposalId and confirmed:true are required.' }] });
      response = await commitProposals(
        new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(args.proposalId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }),
        { params: { proposalId: args.proposalId } },
      );
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Dokkit tool execution failed.' }] });
  }
}
 } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_stage_proposals', requiredScope: 'proposals:write', description: 'Stage natural-language work as reviewable Dokkit Capture proposals. This never writes tasks; the user must approve the exact proposals inside Dokkit.', inputSchema: { type: 'object', properties: { rawText: { type: 'string' }, timeZone: { type: 'string' } }, required: ['rawText'], additionalProperties: false } },
  { name: 'dokkit_commit_approved_proposals', requiredScope: 'proposals:commit', description: 'Commit only after the user approved the exact proposal inside Dokkit. Machine confirmation alone cannot bypass owner approval.', inputSchema: { type: 'object', properties: { proposalId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['proposalId', 'confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['day:read', 'proposals:write', 'proposals:commit'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}

function challenge() {
  return new Headers({
    'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"',
    'Cache-Control': 'no-store',
  });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
}
function jsonRpc(id: unknown, result: unknown, status = 200) {
  return NextResponse.json({ jsonrpc: '2.0', id, result }, { status });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });

  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.2.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools
      .filter((tool) => auth.scopes.includes(tool.requiredScope))
      .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');

  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'This connection is not authorised for ' + tool.requiredScope + '.' }] });
  }

  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Arguments must not include credentials, SQL, or user identifiers.' }] });
  const authorization = request.headers.get('authorization') || '';
  const headers = new Headers({ authorization, 'content-type': 'application/json' });

  try {
    let response: Response;
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only date and timeZone are accepted.' }] });
      if (typeof args.date !== 'string' || typeof args.timeZone !== 'string') return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'date and timeZone are required.' }] });
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date);
      url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
    } else if (name === 'dokkit_stage_proposals') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only rawText and timeZone are accepted.' }] });
      if (typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'rawText must contain 1–20,000 characters.' }] });
      response = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone }) }));
    } else if (name === 'dokkit_commit_approved_proposals') {
      if (!hasOnlyKeys(args, ['proposalId', 'confirmed'])) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Only proposalId and confirmed are accepted.' }] });
      if (typeof args.proposalId !== 'string' || args.confirmed !== true) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'proposalId and confirmed:true are required.' }] });
      response = await commitProposals(
        new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(args.proposalId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }),
        { params: { proposalId: args.proposalId } },
      );
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch {
    return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: 'Dokkit tool execution failed.' }] });
  }
}
