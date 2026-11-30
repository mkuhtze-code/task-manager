import { describe, expect, it } from 'vitest';
import { buildEmailCaptureInput, normalizePoliteEmailRequests, parseDroppedEmailText } from './parseDroppedEmail';

describe('dropped email parsing', () => {
  it('preserves subject, sender, date and body as Capture source text', () => {
    const email = parseDroppedEmailText({
      plain: [
        'From: Morgan Smith <morgan@example.com>',
        'To: me@example.com, Alex Lee <alex@example.com>',
        'Date: Mon, 30 Nov 2026 09:15:00 +1300',
        'Subject: Riverside inspection',
        '',
        'Can we meet at Riverside Apartments tomorrow at 10am?',
        'Please bring the revised quote.',
      ].join('\n'),
    });
    expect(email).not.toBeNull();
    expect(email?.subject).toBe('Riverside inspection');
    expect(email?.sender).toContain('Morgan Smith');
    expect(email?.attendees).toContain('Alex Lee <alex@example.com>');
    expect(email?.attendees).toContain('Morgan Smith <morgan@example.com>');
    expect(email?.rawText).toContain('Subject: Riverside inspection');
    expect(email?.rawText).toContain('tomorrow at 10am');
    expect(email?.notes).toContain('morgan@example.com');
  });

  it('extracts useful text from HTML and retains a message link', () => {
    const email = parseDroppedEmailText({
      html: '<html><head><title>Work order</title></head><body><p>Please inspect the pump room.</p></body></html>',
      uriList: 'https://mail.example.com/message/123',
    });
    expect(email?.title).toBe('Work order');
    expect(email?.rawText).toContain('Please inspect the pump room.');
    expect(email?.messageUrl).toBe('https://mail.example.com/message/123');
    expect(email?.links).toContain('https://mail.example.com/message/123');
  });

  it('decodes multipart RFC822 bodies before Capture sees the email', () => {
    const email = parseDroppedEmailText({
      plain: [
        'MIME-Version: 1.0',
        'From: Morgan <morgan@example.com>',
        'To: Alex <alex@example.com>',
        'Subject: Riverside site meeting',
        'Content-Type: multipart/alternative; boundary="dokkit-boundary"',
        '',
        '--dokkit-boundary',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: quoted-printable',
        '',
        'Can we meet tomorrow at 10am? =E2=80=94 bring the revised quote.',
        '--dokkit-boundary',
        'Content-Type: text/html; charset=UTF-8',
        '',
        '<p>Can we meet tomorrow at 10am?</p>',
        '--dokkit-boundary--',
      ].join('\n'),
    });
    expect(email?.body).toContain('Can we meet tomorrow at 10am? — bring the revised quote.');
    expect(email?.attendees).toContain('Alex <alex@example.com>');
    expect(email?.rawText).toContain('Subject: Riverside site meeting');
  });

  it('decodes encoded MIME subject and sender headers, including folded fields', () => {
    const email = parseDroppedEmailText({
      plain: [
        'From: =?UTF-8?Q?M=C3=B6rgan_Smith?= <morgan@example.com>',
        'To: Alex <alex@example.com>',
        'Subject:',
        ' =?UTF-8?Q?Riverside_=E2=80=94_Inspection?=',
        '',
        'Please meet tomorrow at 10am.',
      ].join('\n'),
    });
    expect(email?.subject).toBe('Riverside — Inspection');
    expect(email?.sender).toBe('Mörgan Smith <morgan@example.com>');
    expect(email?.attendees).toContain('Mörgan Smith <morgan@example.com>');
  });

  it('recognizes Outlook message-list metadata without treating it as a message body', () => {
    const email = parseDroppedEmailText({
      plain: [
        'From\tSubject\tReceived\tSize\tCategories\t',
        'Keagan Schelin\tRe: 12 Munstead Flashing\tWed 25/11\t244 KB\t\t',
      ].join('\n'),
    });
    expect(email).not.toBeNull();
    expect(email?.sender).toBe('Keagan Schelin');
    expect(email?.subject).toBe('Re: 12 Munstead Flashing');
    expect(email?.sentAt).toBe('Wed 25/11');
    expect(email?.body).toBe('');
    expect(email?.contentStatus).toBe('metadata_only');
    expect(email?.rawText).not.toContain('Categories');
    expect(email?.rawText).not.toContain('244 KB');
  });

  it('recognizes an Outlook message-list HTML table as metadata only', () => {
    const email = parseDroppedEmailText({
      html: '<table><thead><tr><th>From</th><th>Subject</th><th>Received</th><th>Size</th><th>Categories</th></tr></thead><tbody><tr><td>Keagan Schelin</td><td>Re: 12 Munstead Flashing</td><td>Wed 25/11</td><td>244 KB</td><td></td></tr></tbody></table>',
    });
    expect(email?.contentStatus).toBe('metadata_only');
    expect(email?.sender).toBe('Keagan Schelin');
    expect(email?.subject).toBe('Re: 12 Munstead Flashing');
    expect(email?.body).toBe('');
  });

  it('marks header-only text as metadata-only so it cannot become a Capture task', () => {
    const email = parseDroppedEmailText({
      plain: [
        'From: Keagan Schelin',
        'Subject: Re: 12 Munstead Flashing',
        'Date: Wed, 25 Nov 2026 09:15:00 +1300',
      ].join('\n'),
    });
    expect(email?.contentStatus).toBe('metadata_only');
    expect(email?.body).toBe('');
  });

  it('keeps the message body first and appends sender/subject as context for Capture', () => {
    const email = parseDroppedEmailText({
      plain: [
        'From: Keagan Schelin',
        'Subject: Re: 12 Munstead Flashing',
        '',
        'Could you please send through the material warranty documents for 12 Munstead Flashing to Keagan by Friday?',
      ].join('\n'),
    });
    const captureText = email ? buildEmailCaptureInput(email) : '';
    expect(captureText.startsWith('Could you please send through')).toBe(true);
    expect(captureText).toBe('send through the material warranty documents for 12 Munstead Flashing to Keagan by Friday');
    expect(captureText).not.toContain('Email subject:');
    expect(captureText).not.toContain('Email sender:');
  });

  it('normalizes clear polite email directives but leaves genuine questions intact', () => {
    expect(normalizePoliteEmailRequests(
      'Could you please send through the material warranty documents for 12 Munstead Flashing to Keagan by Friday?'
    )).toBe('send through the material warranty documents for 12 Munstead Flashing to Keagan by Friday');
    expect(normalizePoliteEmailRequests(
      'Could you please explain what the material warranty covers?'
    )).toBe('Could you please explain what the material warranty covers');
  });

  it('returns null for an empty drag payload', () => {
    expect(parseDroppedEmailText({})).toBeNull();
  });
});
