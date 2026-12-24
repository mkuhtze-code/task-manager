import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { batchIdForRequest, stageCapture } from '@/lib/capture/stage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SOURCES = {
  native: 'Android share or capture',
  shared_record: 'Shared record',
  meeting_voice: 'Meeting voice note',
} as const;

type SourceKey = keyof typeof SOURCES;

function cleanText(value: unknown, max = 20000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * POST /api/capture/stage
 * Authenticated capture ingress for paths outside the web sheet. Every source
 * enters the same review ledger, interpretation and commit writer as the web
 * sheet and email. This route never writes tasks directly.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const source = typeof body.source === 'string' ? body.source as SourceKey : null;
  if (!source || !(source in SOURCES)) {
    return NextResponse.json({ error: 'A supported capture source is required.' }, { status: 400 });
  }

  const title = cleanText(body.title, 500);
  const text = cleanText(body.text, 20000);
  const url = cleanText(body.url, 2000);
  const requestId = cleanText(body.requestId, 128);
  const meetingId = cleanText(body.meetingId, 100);
  const meetingLabel = cleanText(body.meetingLabel, 300);
  const attachmentReference = cleanText(body.attachmentReference, 500);
  const transcriptionNote = cleanText(body.transcriptionNote, 500);
  const sourceText = text || title || url;
  if (!sourceText) return NextResponse.json({ error: 'Enter or share something to capture.' }, { status: 400 });
  if (source === 'meeting_voice' && !meetingId) {
    return NextResponse.json({ error: 'A meeting link is required for a meeting voice note.' }, { status: 400 });
  }

  const lines: string[] = [];
  if (title && title !== sourceText) lines.push(`Title: ${title}`);
  if (url) lines.push(`Shared link: ${url}`);
  if (attachmentReference) lines.push(`Attachment reference: ${attachmentReference}`);
  if (source === 'meeting_voice') {
    lines.push(`Meeting: ${meetingLabel || meetingId} (/meetings/${meetingId})`);
  }
  if (transcriptionNote) lines.push(transcriptionNote);

  const rawText = [title, text, url].filter(Boolean).join('\n').slice(0, 20000);
  try {
    const staged = await stageCapture({
      userId: auth.userId,
      rawText,
      captureText: sourceText,
      source,
      timeZone: typeof body.timeZone === 'string' ? body.timeZone : undefined,
      batchId: requestId ? batchIdForRequest(requestId) : undefined,
      provenance: { sourceLabel: SOURCES[source], lines },
      keepRawDraft: true,
    });
    if (!staged) return NextResponse.json({ error: 'Enter or share something to capture.' }, { status: 400 });
    return NextResponse.json({
      status: 'needs_review',
      saved: true,
      batchId: staged.id,
      duplicate: staged.duplicate,
      proposals: staged.proposals.length,
      message: 'Saved to Incoming for review.',
    }, { status: staged.duplicate ? 200 : 201 });
  } catch (error) {
    console.error('[capture-stage] failed', error instanceof Error ? error.message : error);
    return NextResponse.json({
      error: 'Could not save this capture for review. Your text is still here; retry when ready.',
    }, { status: 503 });
  }
}
