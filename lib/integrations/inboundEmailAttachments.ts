import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const INBOUND_ATTACHMENT_BUCKET = 'inbound-email-attachments';
export const INBOUND_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS = 5;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 30000;

type ResendAttachment = {
  id?: string;
  filename?: string;
  content_type?: string;
  size?: number;
  download_url?: string;
};

type StoredAttachment = {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  extraction_status: 'extracted' | 'unsupported' | 'failed';
  extracted_text: string;
};

const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'text/plain',
  'text/csv',
  'text/html',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

function safeFilename(value: string): string {
  const name = value.split(/[\\/]/).pop() ?? 'attachment';
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'attachment';
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)));
}

function extractText(bytes: Uint8Array, filename: string, contentType: string): {
  status: 'extracted' | 'unsupported';
  text: string;
} {
  const lowerName = filename.toLowerCase();
  const type = contentType.toLowerCase().split(';')[0].trim();
  if (type === 'text/plain' || type === 'text/csv' || lowerName.endsWith('.txt') || lowerName.endsWith('.csv')) {
    return { status: 'extracted', text: new TextDecoder('utf-8', { fatal: false }).decode(bytes).slice(0, MAX_EXTRACTED_CHARS) };
  }
  if (type === 'text/html' || lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    const html = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { status: 'extracted', text: decodeEntities(html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, MAX_EXTRACTED_CHARS) };
  }
  // PDF and image originals are retained intact. OCR/PDF layout extraction is
  // deliberately not guessed here; those formats remain available for review.
  return { status: 'unsupported', text: '' };
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declaredLength = Number(response.headers.get('content-length') ?? 0);
  if (declaredLength > maxBytes || !response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

async function listResendAttachments(emailId: string, apiKey: string): Promise<ResendAttachment[]> {
  const response = await fetch(
    'https://api.resend.com/emails/receiving/' + encodeURIComponent(emailId) + '/attachments?limit=' + MAX_ATTACHMENTS,
    { headers: { Authorization: 'Bearer ' + apiKey } },
  );
  if (!response.ok) throw new Error('Could not retrieve inbound email attachment metadata from Resend.');
  const result = await response.json();
  const rows = result.data?.data ?? result.data ?? [];
  return Array.isArray(rows) ? rows.slice(0, MAX_ATTACHMENTS) : [];
}

export async function storeInboundEmailAttachments(args: {
  emailId: string;
  userId: string;
  inboundMessageId: string;
  apiKey: string;
}): Promise<StoredAttachment[]> {
  const attachments = await listResendAttachments(args.emailId, args.apiKey);
  const stored: StoredAttachment[] = [];
  let totalBytes = 0;

  for (const attachment of attachments) {
    const providerId = typeof attachment.id === 'string' ? attachment.id : '';
    const filename = safeFilename(typeof attachment.filename === 'string' ? attachment.filename : 'attachment');
    const contentType = typeof attachment.content_type === 'string'
      ? attachment.content_type.toLowerCase().split(';')[0].trim()
      : 'application/octet-stream';
    const declaredSize = Number(attachment.size ?? 0);
    const downloadUrl = typeof attachment.download_url === 'string' ? attachment.download_url : '';

    if (!providerId || !downloadUrl || !ALLOWED_TYPES.has(contentType) ||
        !Number.isFinite(declaredSize) || declaredSize <= 0 || declaredSize > INBOUND_ATTACHMENT_MAX_BYTES) {
      continue;
    }
    const parsedUrl = new URL(downloadUrl);
    if (parsedUrl.protocol !== 'https:') continue;

    const response = await fetch(downloadUrl);
    if (!response.ok) throw new Error('Could not download an inbound email attachment.');
    const buffer = await readBoundedBody(response, INBOUND_ATTACHMENT_MAX_BYTES);
    if (!buffer || !buffer.byteLength || totalBytes + buffer.byteLength > MAX_TOTAL_BYTES ||
        (declaredSize && buffer.byteLength > declaredSize + 1024)) {
      continue;
    }

    totalBytes += buffer.byteLength;
    const extracted = extractText(buffer, filename, contentType);
    const storagePath = args.userId + '/' + args.inboundMessageId + '/' + randomUUID() + '_' + filename;
    const { error: uploadError } = await supabaseAdmin.storage.from(INBOUND_ATTACHMENT_BUCKET).upload(
      storagePath, buffer, { contentType, cacheControl: '3600', upsert: false },
    );
    if (uploadError) throw new Error('Could not securely store an inbound email attachment.');

    const { data, error } = await supabaseAdmin.from('inbound_email_attachments').insert({
      user_id: args.userId,
      inbound_message_id: args.inboundMessageId,
      provider_attachment_id: providerId,
      filename,
      content_type: contentType,
      size_bytes: buffer.byteLength,
      storage_path: storagePath,
      extraction_status: extracted.status,
      extracted_text: extracted.text,
    }).select('id,filename,content_type,size_bytes,extraction_status,extracted_text').single();
    if (error || !data) throw new Error('Could not record inbound email attachment metadata.');
    stored.push(data as StoredAttachment);
  }

  return stored;
}
