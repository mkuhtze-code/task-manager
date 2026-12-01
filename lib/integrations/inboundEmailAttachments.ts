import { randomUUID } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const INBOUND_ATTACHMENT_BUCKET = 'inbound-email-attachments';
export const INBOUND_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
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

function extractDocxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes);
  const document = files['word/document.xml'];
  if (!document) return '';
  const xml = strFromU8(document)
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n');
  return decodeEntities(xml.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim().slice(0, MAX_EXTRACTED_CHARS);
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
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || lowerName.endsWith('.docx')) {
    try {
      const text = extractDocxText(bytes);
      return text ? { status: 'extracted', text } : { status: 'unsupported', text: '' };
    } catch {
      return { status: 'unsupported', text: '' };
    }
  }
  // PDF and image originals are retained intact. OCR/PDF layout extraction is
  // deliberately not guessed here; those formats remain available for review.
  return { status: 'unsupported', text: '' };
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
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (!buffer.byteLength || buffer.byteLength > INBOUND_ATTACHMENT_MAX_BYTES ||
        (declaredSize && buffer.byteLength > declaredSize + 1024)) {
      continue;
    }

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
