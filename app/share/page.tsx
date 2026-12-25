'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { authedFetch } from '@/lib/authedFetch';
import { uploadSharedCapture } from '@/lib/capture/shareUpload';

function clean(value: string | null, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

type NativeShareFile = { name?: string; type?: string; size?: number };
type NativeShareFiles = {
  list?: () => string;
  readChunk?: (index: number, offset: number, length: number) => string;
};

const CHUNK_BYTES = 256 * 1024;

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function readNativeShareFiles(native: NativeShareFiles): Promise<File[]> {
  let metadata: NativeShareFile[] = [];
  try {
    metadata = JSON.parse(native.list?.() || '[]');
  } catch {
    metadata = [];
  }
  if (!Array.isArray(metadata) || !metadata.length) return [];
  const files: File[] = [];
  for (let index = 0; index < metadata.length; index += 1) {
    const item = metadata[index] || {};
    const size = Number.isFinite(Number(item.size)) ? Math.max(0, Number(item.size)) : 0;
    const parts: BlobPart[] = [];
    let offset = 0;
    while (offset < size) {
      const length = Math.min(CHUNK_BYTES, size - offset);
      const encoded = native.readChunk?.(index, offset, length) || '';
      if (!encoded) throw new Error('Could not read that shared file. Try sharing it again.');
      const bytes = decodeBase64(encoded);
      if (!bytes.length) throw new Error('Could not read that shared file. Try sharing it again.');
      parts.push(bytes);
      offset += bytes.length;
    }
    if (offset < size) throw new Error('Could not read that shared file. Try sharing it again.');
    files.push(new File(parts, item.name || 'shared-file', {
      type: item.type || 'application/octet-stream',
    }));
  }
  return files;
}

/**
 * PWA Web Share Target landing page. A shared record enters the same
 * authenticated Capture stage as email and Android, then waits in Incoming.
 * In the Android shell, shared image/PDF bytes arrive through the native bridge
 * and upload as multipart to the same stage route.
 */
export default function SharePage() {
  const [status, setStatus] = useState<'saving' | 'saved' | 'error'>('saving');
  const [message, setMessage] = useState('Saving shared item for review…');
  const requestId = useRef(`share-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const submitted = useRef(false);

  async function submit() {
    const params = new URLSearchParams(window.location.search);
    const title = clean(params.get('title'), 500);
    const text = clean(params.get('text'), 20000);
    const url = clean(params.get('url'), 2000);
    const attachment = clean(params.get('attachment'), 500);
    const uploadError = clean(params.get('uploadError'), 300);

    const native = (window as unknown as { DokkitShareFilesNative?: NativeShareFiles })
      .DokkitShareFilesNative;
    let files: File[] = [];
    if (native && typeof native.list === 'function') {
      try {
        files = await readNativeShareFiles(native);
      } catch (error) {
        setStatus('error');
        setMessage(error instanceof Error
          ? error.message
          : 'Dokkit could not read that shared file. Try sharing it again.');
        return;
      }
    }
    if (uploadError && files.length === 0) {
      setStatus('error');
      setMessage(uploadError);
      return;
    }
    if (!title && !text && !url && !attachment && !files.length) {
      setStatus('error');
      setMessage('There was nothing to capture in that share.');
      return;
    }
    setStatus('saving');
    setMessage(files.length ? 'Uploading shared file for review…' : 'Saving shared item for review…');
    try {
      const result = files.length
        ? await uploadSharedCapture(
            {
              title,
              text,
              url,
              requestId: requestId.current,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              attachmentReference: attachment || undefined,
            },
            files,
          )
        : await authedFetch('/api/capture/stage', {
            source: 'shared_record',
            title,
            text,
            url,
            attachmentReference: attachment || undefined,
            requestId: requestId.current,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
      if (result?.saved) {
        setStatus('saved');
        setMessage(result.duplicate ? 'This shared item is already waiting in Incoming.' : 'Saved to Incoming. Review and add it when ready.');
      } else {
        setStatus('error');
        setMessage(result?.error || 'Could not save this share. Sign in, then try again.');
      }
    } catch {
      setStatus('error');
      setMessage('Could not reach Dokkit. Your share text is still here; try again.');
    }
  }

  useEffect(() => {
    if (submitted.current) return;
    submitted.current = true;
    void submit();
    // Only run for the initial share landing query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="incoming-page" style={{ maxWidth: 640, margin: '0 auto', padding: 24 }}>
      <span className="incoming-page__eyebrow">DOKKIT · SHARED RECORD</span>
      <h1>Shared to Dokkit</h1>
      <p role="status">{message}</p>
      {status === 'error' ? (
        <button type="button" className="btn btn-steel" onClick={() => void submit()}>Try again</button>
      ) : null}
      {status === 'saved' ? (
        <p><Link href="/incoming" className="btn btn-steel">Open Incoming to review</Link></p>
      ) : null}
      <p><Link href="/">Back to Today</Link></p>
    </main>
  );
}
