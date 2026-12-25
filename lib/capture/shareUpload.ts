import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';

export const SHARED_CAPTURE_MAX_FILES = 5;
export const SHARED_CAPTURE_MAX_BYTES = 10 * 1024 * 1024;
export const SHARED_CAPTURE_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const SHARED_TOO_LARGE_MESSAGE =
  'That file is too big for Dokkit. Share a photo or PDF up to 10 MB.';
export const SHARED_TOO_MANY_MESSAGE =
  'Dokkit can add up to 5 shared files at once. Share fewer files and try again.';
export const SHARED_UNSUPPORTED_MESSAGE =
  'Dokkit can add photos and PDFs from a share. That file type is not supported.';
export const SHARED_UPLOAD_FAILED_MESSAGE =
  'Dokkit could not upload that file. Your share text is still here; try again.';

const ALLOWED_SHARE_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export type ShareUploadFields = {
  title: string;
  text: string;
  url: string;
  requestId: string;
  timeZone: string;
  attachmentReference?: string;
};

export type ShareUploadResult = {
  saved?: boolean;
  duplicate?: boolean;
  error?: string;
  [key: string]: unknown;
};

export function validateSharedFiles(files: Array<{ name?: string; size: number; type?: string }>): string | null {
  if (files.length > SHARED_CAPTURE_MAX_FILES) return SHARED_TOO_MANY_MESSAGE;
  let total = 0;
  for (const file of files) {
    if (!Number.isFinite(file.size) || file.size <= 0) {
      return 'That shared file is empty. Try sharing it again.';
    }
    if (file.size > SHARED_CAPTURE_MAX_BYTES) return SHARED_TOO_LARGE_MESSAGE;
    total += file.size;
    if (total > SHARED_CAPTURE_MAX_TOTAL_BYTES) return SHARED_TOO_LARGE_MESSAGE;
    const type = (file.type || '').toLowerCase().split(';')[0].trim();
    if (type && !ALLOWED_SHARE_TYPES.has(type)) return SHARED_UNSUPPORTED_MESSAGE;
  }
  return null;
}

/** Build the multipart body the browser sends for shared image/PDF bytes. */
export function buildSharedCaptureFormData(fields: ShareUploadFields, files: File[]): FormData {
  const form = new FormData();
  form.append('source', 'shared_record');
  form.append('title', fields.title);
  form.append('text', fields.text);
  form.append('url', fields.url);
  form.append('requestId', fields.requestId);
  form.append('timeZone', fields.timeZone);
  if (fields.attachmentReference) form.append('attachmentReference', fields.attachmentReference);
  for (const file of files) {
    form.append('file', file, file.name || 'shared-file');
  }
  return form;
}

export async function uploadSharedCapture(
  fields: ShareUploadFields,
  files: File[],
): Promise<ShareUploadResult> {
  const guard = validateSharedFiles(files);
  if (guard) return { saved: false, error: guard };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  const response = await fetch(apiUrl('/api/capture/stage'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: buildSharedCaptureFormData(fields, files),
  });
  let result: ShareUploadResult = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }
  if (!response.ok) {
    return {
      ...result,
      saved: false,
      error: result?.error || SHARED_UPLOAD_FAILED_MESSAGE,
    };
  }
  return result;
}
