import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { compactResult } from '@/lib/mcp/compactResult';
import { toolTokenSamples } from './fixtures/toolTokenSamples';

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: () => { throw new Error('no database in the token budget test'); } } }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => auth(...args) }));

import { POST } from '@/app/api/mcp/route';

/**
 * Token budget: one recorded sample response per tool, plus the tool list.
 * A change that makes any of them bigger fails this test on purpose.
 * Characters are counted on the exact JSON the server sends.
 * Estimated tokens are characters / 4.
 *
 * A budget goes up only with a clear reason, in the same change that needs it.
 */
const TOOL_LIST_BUDGET_CHARS = 34090;

const allScopes = ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'];
const bearer = 'Bearer dkt_live_' + 'a'.repeat(44);

function listRequest() {
  return new NextRequest('https://dokkit.space/app/api/mcp', {
    method: 'POST',
    headers: { authorization: bearer, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
}

/** The size of one tools/call response: one text copy, empty values removed. */
function callChars(sample: unknown) {
  const text = JSON.stringify(compactResult(sample));
  return JSON.stringify({ jsonrpc: '2.0', id: 1, result: { isError: false, content: [{ type: 'text', text }] } }).length;
}

describe('MCP token budget', () => {
  it('keeps the tool list inside its budget', async () => {
    auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: allScopes });
    const response = await POST(listRequest());
    const body = await response.json();
    const tools = body.result.tools as { name: string }[];
    const chars = JSON.stringify(tools).length;
    expect(tools.length).toBe(42);
    expect(chars).toBeLessThanOrEqual(TOOL_LIST_BUDGET_CHARS);
  });

  it('has exactly one recorded sample per listed tool', async () => {
    auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: allScopes });
    const response = await POST(listRequest());
    const body = await response.json();
    const listed = (body.result.tools as { name: string }[]).map((tool) => tool.name).sort();
    const sampled = toolTokenSamples.map((entry) => entry.tool).sort();
    expect(sampled).toEqual(listed);
  });

  it.each(toolTokenSamples.map((entry) => [entry.tool, entry] as const))('%s result stays inside its budget', (_tool, entry) => {
    const chars = callChars(entry.sample);
    expect(chars, entry.tool + ' result size in characters').toBeLessThanOrEqual(entry.budgetChars);
  });

  it('removes null, empty array and empty object fields and keeps false, 0 and empty text', () => {
    const compacted = compactResult({ a: null, b: [], c: {}, d: 0, e: false, f: '', g: [null, { h: null }], i: { j: 1 } });
    expect(JSON.stringify(compacted)).toBe('{"d":0,"e":false,"f":"","i":{"j":1}}');
  });
});
