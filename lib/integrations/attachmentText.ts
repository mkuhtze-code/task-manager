import { inflateSync, strFromU8 } from 'fflate';

/**
 * Best-effort text extraction for attachments that are retained even when
 * their text cannot be read. PDF text is read locally; image OCR uses the
 * configured Gemini key when present. A missing key is a readable note, never
 * a failed capture.
 */
export type AttachmentExtractionStatus = 'extracted' | 'unsupported' | 'failed';

export type AttachmentExtraction = {
  status: AttachmentExtractionStatus;
  text: string;
};

function pdfLiteralStrings(content: string): string {
  const parts: string[] = [];
  const pattern = /\((?:\\.|[^\\()])*\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    const raw = match[0].slice(1, -1);
    const decoded = raw
      .replace(/\\([nrtbf()\\])/g, (_all, ch: string) => ({
        n: '\n', r: '\n', t: ' ', b: ' ', f: ' ', '(': '(', ')': ')', '\\': '\\',
      })[ch] ?? ch)
      .replace(/\\([0-7]{1,3})/g, (_all, oct: string) => String.fromCharCode(parseInt(oct, 8)));
    if (decoded.trim()) parts.push(decoded);
  }
  return parts.join(' ');
}

function textFromPdfStream(content: string): string {
  const chunks: string[] = [];
  const textShowing = /(?:\[(?:[^\]]|\](?!\s*TJ))+\]|\((?:\\.|[^\\()])*\))\s*(?:Tj|TJ|'|")/g;
  let match: RegExpExecArray | null;
  while ((match = textShowing.exec(content)) !== null) {
    const chunk = pdfLiteralStrings(match[0]);
    if (chunk.trim()) chunks.push(chunk.trim());
  }
  return chunks.join(' ');
}

export function extractPdfText(bytes: Uint8Array, maxChars = 30000): string {
  let source = '';
  for (let i = 0; i < bytes.length; i += 1) source += String.fromCharCode(bytes[i]);
  const chunks: string[] = [];
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(source)) !== null) {
    const raw = match[1];
    let readable = raw;
    if (!/T[jJ]/.test(raw)) {
      try {
        const binary = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) binary[i] = raw.charCodeAt(i) & 0xff;
        readable = strFromU8(inflateSync(binary));
      } catch {
        continue;
      }
    }
    const text = textFromPdfStream(readable);
    if (text) chunks.push(text);
    if (chunks.join(' ').length >= maxChars) break;
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

export async function extractImageTextWithGemini(
  bytes: Uint8Array,
  contentType: string,
  apiKey = process.env.GEMINI_API_KEY,
): Promise<string> {
  if (!apiKey) return '';
  const model = process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash';
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: 'Transcribe only the readable text in this image. Return plain text and nothing else.' },
              { inline_data: { mime_type: contentType, data: Buffer.from(bytes).toString('base64') } },
            ],
          }],
          generationConfig: { temperature: 0, maxOutputTokens: 4096 },
        }),
      },
    );
    if (!response.ok) return '';
    const result = await response.json();
    const parts = result?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
      .map((part: { text?: unknown }) => (typeof part?.text === 'string' ? part.text : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 30000);
  } catch {
    return '';
  }
}

export async function extractAttachmentText(
  bytes: Uint8Array,
  filename: string,
  contentType: string,
  options: { geminiApiKey?: string; maxChars?: number } = {},
): Promise<AttachmentExtraction> {
  const maxChars = options.maxChars ?? 30000;
  const type = contentType.toLowerCase().split(';')[0].trim();
  const lowerName = filename.toLowerCase();
  try {
    if (type === 'text/plain' || type === 'text/csv') {
      return {
        status: 'extracted',
        text: new TextDecoder('utf-8', { fatal: false }).decode(bytes).slice(0, maxChars),
      };
    }
    if (type === 'text/html') {
      const html = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return {
        status: 'extracted',
        text: html
          .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
          .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
          .replace(/[ \t]+/g, ' ')
          .replace(/\s*\n\s*/g, '\n')
          .trim()
          .slice(0, maxChars),
      };
    }
    if (type === 'application/pdf' || lowerName.endsWith('.pdf')) {
      const text = extractPdfText(bytes, maxChars);
      return text ? { status: 'extracted', text } : { status: 'unsupported', text: '' };
    }
    if (type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/i.test(lowerName)) {
      const text = await extractImageTextWithGemini(bytes, type || 'image/jpeg', options.geminiApiKey);
      return text ? { status: 'extracted', text } : { status: 'unsupported', text: '' };
    }
    return { status: 'unsupported', text: '' };
  } catch {
    return { status: 'failed', text: '' };
  }
}
