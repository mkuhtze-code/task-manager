import { describe, expect, it, vi } from 'vitest';
import { parseDroppedEmail, parseDroppedEmailTransfer } from '../parseDroppedEmail';

function transfer(values: Record<string, string>, files: File[] = []): DataTransfer {
  return {
    files,
    getData: vi.fn((type: string) => values[type] ?? ''),
  } as unknown as DataTransfer;
}

describe('dropped email intake', () => {
  it('preserves subject, sender, date, recipients, body and link in Capture text', () => {
    const email = parseDroppedEmail(transfer({
      'text/plain': 'From: Alex Smith <alex@example.com>\nTo: Sam <sam@example.com>\nDate: Mon, 30 Nov 2026 09:00:00 +1300\nSubject: Riverside — confirm site access\n\nPlease confirm access for the inspection tomorrow at 10am.\nhttps://mail.example/message/42',
    }));
    expect(email).not.toBeNull();
    expect(email?.title).toBe('Riverside — confirm site access');
    expect(email?.sender).toContain('Alex Smith');
    expect(email?.recipients.join(' ')).toContain('Sam');
    expect(email?.captureText).toContain('Please confirm access');
    expect(email?.captureText).toContain('https://mail.example/message/42');
  });

  it('reads RFC822 multipart .eml and retains calendar attendees', async () => {
    const raw = [
      'From: Alex Smith <alex@example.com>',
      'To: Sam <sam@example.com>',
      'Date: Mon, 30 Nov 2026 09:00:00 +1300',
      'Subject: Riverside inspection',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="mail-boundary"',
      '',
      '--mail-boundary',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Please meet the site manager tomorrow at 10am.',
      '--mail-boundary',
      'Content-Type: text/calendar; method=REQUEST',
      '',
      'BEGIN:VCALENDAR',
      'ATTENDEE;CN="Sam Smith":mailto:sam@example.com',
      'END:VCALENDAR',
      '--mail-boundary--',
    ].join('\r\n');
    const file = {
      name: 'inspection.eml',
      type: 'message/rfc822',
      size: raw.length,
      text: async () => raw,
    } as unknown as File;
    const email = await parseDroppedEmailTransfer(transfer({}, [file]));
    expect(email?.title).toBe('Riverside inspection');
    expect(email?.body).toContain('site manager');
    expect(email?.attendees.join(' ')).toContain('sam@example.com');
    expect(email?.captureText).toContain('Attendees:');
  });

  it('classifies a clearly framed work order as a job proposal', () => {
    const email = parseDroppedEmail(transfer({
      'text/plain': 'From: BuildCo <ops@buildco.example>\nSubject: Work order #44 — Riverside Apartments\n\nPlease schedule the new job at Site address: 12 Riverside Road. Scope of works attached.',
    }));
    expect(email?.suggestedKind).toBe('job');
    expect(email?.jobName).toBe('Riverside Apartments');
    expect(email?.locationHint).toContain('12 Riverside Road');
  });

  it('does not turn an unrelated file into a task title', async () => {
    const file = { name: 'invoice.pdf', type: 'application/pdf', size: 10, text: async () => 'binary' } as unknown as File;
    expect(await parseDroppedEmailTransfer(transfer({}, [file]))).toBeNull();
  });
});
