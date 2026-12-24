import { describe, expect, it } from 'vitest';
import { extractAttachmentText, extractPdfText } from '../attachmentText';

function pdfWithText(text: string): Uint8Array {
  const body = `%PDF-1.4\n1 0 obj<<>>stream\nBT /F1 12 Tf 72 720 Td (${text}) Tj ET\nendstream\nendobj\n%%EOF`;
  return new TextEncoder().encode(body);
}

describe('attachment text extraction', () => {
  it('reads text from a PDF attachment', async () => {
    const bytes = pdfWithText('Call Ben about the roof quote');
    expect(extractPdfText(bytes)).toBe('Call Ben about the roof quote');
    await expect(extractAttachmentText(bytes, 'quote.pdf', 'application/pdf')).resolves.toEqual({
      status: 'extracted',
      text: 'Call Ben about the roof quote',
    });
  });

  it('returns a plain unsupported result for an image when OCR is not configured', async () => {
    const result = await extractAttachmentText(
      new Uint8Array([1, 2, 3]),
      'site-photo.jpg',
      'image/jpeg',
      { geminiApiKey: '' },
    );
    expect(result).toEqual({ status: 'unsupported', text: '' });
  });

  it('returns a plain unsupported result for a scanned PDF with no readable text', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4\nstream\n/image-does-not-exist Do\nendstream\n%%EOF');
    await expect(extractAttachmentText(bytes, 'scan.pdf', 'application/pdf')).resolves.toEqual({
      status: 'unsupported',
      text: '',
    });
  });
});
