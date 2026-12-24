import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  loadContext: vi.fn(),
  interpret: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'user_settings') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: 'Pacific/Auckland' }, error: null }) }) }),
        };
      }
      return {
        insert: (value: unknown) => {
          mocks.insert(table, value);
          const result = { data: { id: (value as { id: string }).id, created_at: 'now', expires_at: 'later' }, error: null };
          return { select: () => ({ single: async () => result }) };
        },
      };
    },
  },
}));
vi.mock('@/lib/capture/serverCapture', () => ({
  loadServerCaptureContext: (...args: unknown[]) => mocks.loadContext(...args),
  interpretServerCapture: (...args: unknown[]) => mocks.interpret(...args),
}));
vi.mock('@/lib/capture/resolve', () => ({
  resolveCaptureProposals: (...args: unknown[]) => mocks.resolve(...args),
}));
vi.mock('@/lib/capture/parseDroppedEmail', () => ({
  normalizePoliteEmailRequests: (text: string) => text,
}));

import { batchIdForRequest, describeAttachment, stageCapture } from '../stage';

describe('stageCapture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadContext.mockResolvedValue({
      context: { graph: { tasks: [], jobs: [], places: [] }, acceptedCorrections: [], learnedEvidence: [] },
      error: null,
    });
    mocks.interpret.mockReturnValue({
      proposals: [{ proposalId: 'p1', operation: 'create', summary: 'Call Ben', sourceText: 'Call Ben', selected: true }],
    });
    mocks.resolve.mockImplementation(({ proposals }: { proposals: unknown[] }) => proposals);
  });

  it('stages the same interpreted proposal shape with source provenance in Info', async () => {
    const staged = await stageCapture({
      userId: 'user-1',
      rawText: 'Call Ben',
      source: 'native',
      provenance: { sourceLabel: 'Android share or capture' },
      keepRawDraft: true,
    });
    expect(staged?.proposals).toHaveLength(1);
    const row = mocks.insert.mock.calls[0][1];
    expect(row).toMatchObject({ user_id: 'user-1', source: 'native', status: 'needs_review' });
    expect(row.proposals[0].info).toContain('Captured from: Android share or capture');
    expect(row.proposals[0].status).toBe('pending');
    expect(row.proposals[0].selected).toBe(true);
  });

  it('keeps the raw capture as a review draft when interpretation finds nothing ready', async () => {
    mocks.interpret.mockReturnValue({ proposals: [] });
    mocks.resolve.mockImplementation(({ proposals }: { proposals: unknown[] }) => proposals);
    const staged = await stageCapture({
      userId: 'user-1',
      rawText: 'Remember the gate code is 4482',
      source: 'shared_record',
      provenance: { sourceLabel: 'Shared record', lines: ['Shared link: https://example.com'] },
      keepRawDraft: true,
    });
    expect(staged?.proposals).toHaveLength(1);
    const row = mocks.insert.mock.calls[0][1];
    expect(row.proposals[0].summary).toContain('Remember the gate code is 4482');
    expect(row.proposals[0].info).toContain('Captured from: Shared record');
    expect(row.proposals[0].info).toContain('Shared link: https://example.com');
  });

  it('does not create a raw draft for email when there is no proposal', async () => {
    mocks.interpret.mockReturnValue({ proposals: [] });
    const staged = await stageCapture({
      userId: 'user-1',
      rawText: 'FYI only',
      source: 'email',
      provenance: { sourceLabel: 'Email' },
      keepRawDraft: false,
    });
    expect(staged).toBeNull();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('describes readable, unreadable and failed attachments in plain Info notes', () => {
    expect(describeAttachment({ filename: 'quote.pdf', content_type: 'application/pdf', extraction_status: 'extracted' }))
      .toBe('Attachment: quote.pdf (stored; text used for understanding)');
    expect(describeAttachment({ filename: 'photo.jpg', content_type: 'image/jpeg', extraction_status: 'unsupported' }))
      .toBe('Attachment: photo.jpg (stored; text could not be read, so no text was used)');
    expect(describeAttachment({ filename: 'broken.pdf', content_type: 'application/pdf', extraction_status: 'failed' }))
      .toBe('Attachment: broken.pdf (stored; text extraction failed, so no text was used)');
  });

  it('builds a stable UUID batch id for a retried Android request', () => {
    const first = batchIdForRequest('native-request-1');
    expect(first).toBe(batchIdForRequest('native-request-1'));
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(batchIdForRequest('native-request-2')).not.toBe(first);
  });
});
