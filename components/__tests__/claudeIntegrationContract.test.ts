import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Claude day-ledger integration contract', () => {
  const auth = read('lib/claude/apiAuth.ts');
  const keys = read('app/api/claude/keys/route.ts');
  const day = read('app/api/claude/v1/day/route.ts');
  const jobs = read('app/api/claude/v1/jobs/route.ts');
  const proposals = read('app/api/claude/v1/proposals/route.ts');
  const commit = read('app/api/claude/v1/proposals/[proposalId]/commit/route.ts');
  const migration = read('supabase/migrations/20261130000200_claude_api.sql');
  const docs = read('docs/CLAUDE_INTEGRATION.md');

  it('stores only hashed, revocable, per-user scoped credentials', () => {
    expect(auth).toContain("createHash('sha256')");
    expect(auth).toContain(".is('revoked_at', null)");
    expect(auth).toContain("checkRateLimit('claude-api:' + key.id)");
    expect(auth).toContain("from('account_status')");
    expect(keys).toContain("randomBytes(32).toString('base64url')");
    expect(keys).toContain('key_hash: keyHash');
    expect(keys).toContain("action: 'credential.revoked'");
    expect(migration).toContain('enable row level security');
    expect(migration).toContain('revoke all');
    expect(migration).toContain('to service_role');
  });

  it('reads the real day model and separately scopes job access', () => {
    expect(day).toContain("verifyClaudeApiKey(req, 'read:day')");
    expect(day).toContain('deriveDayObjectSegments');
    expect(day).toContain('buildClaudeCapacitySnapshot');
    expect(day).toContain("auth.scopes.includes('read:jobs')");
    expect(jobs).toContain("verifyClaudeApiKey(req, 'read:jobs')");
  });

  it('interprets and resolves proposals before a review-gated canonical commit', () => {
    expect(proposals).toContain('interpretCapture({');
    expect(proposals).toContain('resolveCaptureProposals({');
    expect(proposals).toContain('idempotencyTaskId');
    expect(proposals).toContain("status: 'needs_review'");
    expect(commit).toContain('body.approved !== true');
    expect(commit).toContain('commitCaptureProposals({');
    expect(commit).toContain("origin: 'claude'");
    expect(commit).toContain(".eq('user_id', auth.userId)");
  });

  it('documents the HTTP tools and explicit approval rule', () => {
    expect(docs).toContain('read_day');
    expect(docs).toContain('read_jobs');
    expect(docs).toContain('create_task_proposal');
    expect(docs).toContain('commit_approved_proposal');
    expect(docs).toContain('explicit approval');
    expect(docs).toContain('no SQL');
  });
});
