import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { batchIdForRequest, describeAttachment, stageCapture } from '@/lib/capture/stage';
import {
  CaptureAttachmentError,
  INBOUND_ATTACHMENT_BUCKET,
  SHARED_CAPTURE_MAX_BYTES,
  SHARED_CAPTURE_MAX_FILES,
  SHARED_CAPTURE_MAX_TOTAL_BYTES,
  SHARED_TOO_LARGE_MESSAGE,
  SHARED_TOO_MANY_MESSAGE,
  SHARED_UNSUPPORTED_MESSAGE,
  SHARED_UPLOAD_FAILED_MESSAGE,
  isAllowedSharedCaptureType,
  recordSharedCaptureAttachments,
  uploadSharedCaptureFiles,
} from '@/lib/integrations/inboundEmailAttachments';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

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

function formText(form: FormData, name: string, max = 20000): string {
  const value = form.get(name);
  return typeof value === 'string' ? cleanText(value, max) : '';
}

function isUploadedFile(value: FormDataEntryValue): value is File {
  return typeof value === 'object' && value !== null && 'arrayBuffer' in value && 'size' in value;
}

async function removeUploadedFiles(paths: string[]): Promise<void> {
  if (!paths.length) return;
  try {
    await supabaseAdmin.storage.from(INBOUND_ATTACHMENT_BUCKET).remove(paths);
  } catch {
    // Best-effort cleanup only.
  }
}

async function stageAndRespond(args: {
  auth: { userId: string };
  source: SourceKey;
  title: string;
  text: string;
  url: string;
  requestId: string;
  meetingId: string;
  meetingLabel: string;
  attachmentReference: string;
  transcriptionNote: string;
  timeZone?: string;
  files: Array<{ filename: string; contentType: string; bytes: Uint8Array }>;
}) {
  let pendingAttachments: Awaited<ReturnType<typeof uploadSharedCaptureFiles>> = [];
  if (args.files.length) {
    pendingAttachments = await uploadSharedCaptureFiles({
      userId: args.auth.userId,
      files: args.files,
    });
  }
  const attachmentLines = pendingAttachments.map((item) => describeAttachment(item));
  const fallbackFileTitle = pendingAttachments[0]?.filename ?? '';
  const title = args.title || (pendingAttachments.length && !args.text && !args.url ? fallbackFileTitle : '');
  const sourceText = args.text || title || args.url;
  if (!sourceText) {
    if (pendingAttachments.length) {
      await removeUploadedFiles(pendingAttachments.map((item) => item.storage_path));
    }
    return NextResponse.json({ error: 'Enter or share something to capture.' }, { status: 400 });
  }
  if (args.source === 'meeting_voice' && !args.meetingId) {
    if (pendingAttachments.length) {
      await removeUploadedFiles(pendingAttachments.map((item) => item.storage_path));
    }
    return NextResponse.json({ error: 'A meeting link is required for a meeting voice note.' }, { status: 400 });
  }

  const lines: string[] = [];
  if (title && title !== sourceText) lines.push(`Title: ${title}`);
  if (args.url) lines.push(`Shared link: ${args.url}`);
  if (args.attachmentReference) lines.push(`Attachment reference: ${args.attachmentReference}`);
  lines.push(...attachmentLines);
  if (args.source === 'meeting_voice') {
    lines.push(`Meeting: ${args.meetingLabel || args.meetingId} (/meetings/${args.meetingId})`);
  }
  if (args.transcriptionNote) lines.push(args.transcriptionNote);

  const rawText = [title, args.text, args.url].filter(Boolean).join('\n').slice(0, 20000);
  let staged: Awaited<ReturnType<typeof stageCapture>> = null;
  try {
    staged = await stageCapture({
      userId: args.auth.userId,
      rawText,
      captureText: sourceText,
      source: args.source,
      timeZone: args.timeZone,
      batchId: args.requestId ? batchIdForRequest(args.requestId) : undefined,
      provenance: { sourceLabel: SOURCES[args.source], lines },
      keepRawDraft: true,
    });
    if (!staged) {
      if (pendingAttachments.length) {
        await removeUploadedFiles(pendingAttachments.map((item) => item.storage_path));
      }
      return NextResponse.json({ error: 'Enter or share something to capture.' }, { status: 400 });
    }
    if (pendingAttachments.length) {
      await recordSharedCaptureAttachments({
        userId: args.auth.userId,
        batchId: staged.id,
        attachments: pendingAttachments,
      });
    }
    return NextResponse.json({
      status: 'needs_review',
      saved: true,
      batchId: staged.id,
      duplicate: staged.duplicate,
      proposals: staged.proposals.length,
      attachments: pendingAttachments.length,
      message: 'Saved to Incoming for review.',
    }, { status: staged.duplicate ? 200 : 201 });
  } catch (error) {
    if (pendingAttachments.length) {
      await removeUploadedFiles(pendingAttachments.map((item) => item.storage_path));
      if (staged && !staged.duplicate) {
        try {
          await supabaseAdmin.from('integration_proposals').delete()
            .eq('id', staged.id).eq('user_id', args.auth.userId);
        } catch {
          // Best-effort cleanup only.
        }
      }
    }
    console.error('[capture-stage] failed', error instanceof Error ? error.message : error);
    if (error instanceof CaptureAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json({
      error: 'Could not save this capture for review. Your text is still here; retry when ready.',
    }, { status: 503 });
  }
}

/**
 * POST /api/capture/stage
 * Authenticated capture ingress for paths outside the web sheet. Every source
 * enters the same review ledger, interpretation and commit writer as the web
 * sheet and email. This route never writes tasks directly.
 *
 * JSON keeps text-only shares working. Multipart/form-data carries shared image
 * and PDF bytes, uploads them to the private capture attachment bucket, then
 * links them to the staged batch so Incoming can open them.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.startsWith('multipart/form-data')) {
    const declaredLength = Number(request.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) &&
        declaredLength > SHARED_CAPTURE_MAX_TOTAL_BYTES + 1024 * 1024) {
      return NextResponse.json({ error: SHARED_TOO_LARGE_MESSAGE }, { status: 413 });
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Could not read the shared file. Try again.' }, { status: 400 });
    }
    const source = formText(form, 'source', 100) as SourceKey;
    if (!source || !(source in SOURCES)) {
      return NextResponse.json({ error: 'A supported capture source is required.' }, { status: 400 });
    }
    const rawFiles = form.getAll('file').filter(isUploadedFile);
    if (rawFiles.length > SHARED_CAPTURE_MAX_FILES) {
      return NextResponse.json({ error: SHARED_TOO_MANY_MESSAGE }, { status: 413 });
    }
    let totalBytes = 0;
    const files: Array<{ filename: string; contentType: string; bytes: Uint8Array }> = [];
    for (const file of rawFiles) {
      const fileType = (file.type || 'application/octet-stream').toLowerCase().split(';')[0].trim();
      if (file.size <= 0) {
        return NextResponse.json({ error: 'That shared file is empty. Try sharing it again.' }, { status: 400 });
      }
      if (file.size > SHARED_CAPTURE_MAX_BYTES) {
        return NextResponse.json({ error: SHARED_TOO_LARGE_MESSAGE }, { status: 413 });
      }
      totalBytes += file.size;
      if (totalBytes > SHARED_CAPTURE_MAX_TOTAL_BYTES) {
        return NextResponse.json({ error: SHARED_TOO_LARGE_MESSAGE }, { status: 413 });
      }
      if (!isAllowedSharedCaptureType(fileType)) {
        return NextResponse.json({ error: SHARED_UNSUPPORTED_MESSAGE }, { status: 415 });
      }
      files.push({
        filename: file.name || 'shared-file',
        contentType: fileType,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    }
    const title = formText(form, 'title', 500);
    const text = formText(form, 'text', 20000);
    const url = formText(form, 'url', 2000);
    if (!title && !text && !url && !files.length) {
      return NextResponse.json({ error: 'There was nothing to capture in that share.' }, { status: 400 });
    }
    try {
      return await stageAndRespond({
        auth,
        source,
        title,
        text,
        url,
        requestId: formText(form, 'requestId', 128),
        meetingId: formText(form, 'meetingId', 100),
        meetingLabel: formText(form, 'meetingLabel', 300),
        attachmentReference: formText(form, 'attachmentReference', 500),
        transcriptionNote: formText(form, 'transcriptionNote', 500),
        timeZone: formText(form, 'timeZone', 100) || undefined,
        files,
      });
    } catch (error) {
      console.error('[capture-stage] shared upload failed', error instanceof Error ? error.message : error);
      if (error instanceof CaptureAttachmentError) {
        return NextResponse.json({ error: error.message }, { status: 503 });
      }
      return NextResponse.json({ error: SHARED_UPLOAD_FAILED_MESSAGE }, { status: 503 });
    }
  }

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

  return stageAndRespond({
    auth,
    source,
    title: cleanText(body.title, 500),
    text: cleanText(body.text, 20000),
    url: cleanText(body.url, 2000),
    requestId: cleanText(body.requestId, 128),
    meetingId: cleanText(body.meetingId, 100),
    meetingLabel: cleanText(body.meetingLabel, 300),
    attachmentReference: cleanText(body.attachmentReference, 500),
    transcriptionNote: cleanText(body.transcriptionNote, 500),
    timeZone: typeof body.timeZone === 'string' ? body.timeZone : undefined,
    files: [],
  });
}
