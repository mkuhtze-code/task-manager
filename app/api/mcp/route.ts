import { NextRequest, NextResponse } from 'next/server';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { GET as readDay } from '@/app/api/claude/v1/day/route';
import { POST as stageProposals } from '@/app/api/claude/v1/proposals/route';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';

export const runtime = 'nodejs';

const RESOURCE_METADATA_URL = 'https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp';

type McpScope = 'day:read' | 'proposals:write' | 'proposals:commit';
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
  { name: 'dokkit_read_day', requiredScope: 'day:read', description: 'Read the authenticated user’s Dokkit day. Capacity is only returned when supported by saved work-window and estimate data; this tool does not invent capacity.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, required: ['date', 'timeZone'], additionalProperties: false } },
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
