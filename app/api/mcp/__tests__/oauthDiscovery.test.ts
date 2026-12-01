import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/claudeAuth', () => ({
  authenticateClaudeRequest: vi.fn(),
}));

import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { POST } from '../route';
import { GET as getProtectedResourceMetadata } from '@/app/.well-known/oauth-protected-resource/api/mcp/route';

const authenticate = vi.mocked(authenticateClaudeRequest);

describe('Dokkit MCP OAuth discovery', () => {
  beforeEach(() => vi.resetAllMocks());

  it('returns an OAuth resource-metadata challenge before authentication', async () => {
    authenticate.mockResolvedValue({ ok: false, error: 'A valid Dokkit OAuth access token is required.', status: 401 });
    const request = new NextRequest('https://www.dokkit.space/app/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });

    const response = await POST(request);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp"',
    );
  });

  it('publishes the Supabase OAuth authorization server for this MCP resource', async () => {
    const response = await getProtectedResourceMetadata();
    const metadata = await response.json();

    expect(metadata.resource).toBe('https://www.dokkit.space/app/api/mcp');
    expect(metadata.authorization_servers).toEqual([
      'https://mmxazcmhckngolecgyxw.supabase.co/auth/v1',
    ]);
    expect(metadata.bearer_methods_supported).toContain('header');
  });

  it('serves MCP initialization after a validated OAuth access token', async () => {
    authenticate.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      tokenId: null,
      scopes: ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'],
      authMethod: 'oauth',
    });
    const request = new NextRequest('https://www.dokkit.space/app/api/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer oauth-access-token', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'initialize' }),
    });

    const response = await POST(request);
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.result.serverInfo.name).toBe('dokkit');
    expect(authenticate).toHaveBeenCalledWith(request, 'today:read');
  });
});
